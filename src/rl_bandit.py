"""Reinforcement Learning Contextual Bandit Engine untuk AI e-Library BPJS Kesehatan.

Mengimplementasikan 3 algoritma Contextual Bandit yang belajar langsung dari feedback
pengguna (rating 1-5 -> reward [0, 1]) serta 1 baseline statis BGE-M3 tanpa RL:
1. LinUCB (Linear Upper Confidence Bound dengan ridge prior)
2. Linear Thompson Sampling (Bayesian Linear Posterior Sampling)
3. Neural Contextual Bandit (2-layer MLP dengan online SGD + replay buffer & epsilon-greedy)
4. Baseline BGE-M3 (tanpa pembaruan policy RL)

Catatan Integritas:
- Seluruh fitur konteks berasal dari vektor semantik BGE-M3 dan skor numerik gap kompetensi
  (tanpa aturan kata kunci if-else / rule-based).
- Evaluasi benchmark simulasi dipisahkan secara eksplisit dari log feedback pengguna nyata.
"""
from __future__ import annotations

import json
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from threading import RLock
from typing import Any, Literal

import numpy as np
import pandas as pd

RLAlgorithm = Literal["linucb", "thompson_sampling", "neural_bandit", "baseline_bge_m3"]
SUPPORTED_RL_ALGORITHMS: tuple[RLAlgorithm, ...] = (
    "linucb",
    "thompson_sampling",
    "neural_bandit",
    "baseline_bge_m3",
)
CONTEXT_DIM = 16
SEMANTIC_PROJ_DIM = 9


class DuplicateFeedbackError(ValueError):
    """Dilempar ketika feedback dikirim ulang untuk pasangan rekomendasi & buku yang sama."""


class RecommendationNotFoundError(KeyError):
    """Dilempar ketika token recommendation_id atau buku tidak ditemukan dalam sesi RL."""


def _sigmoid(z: np.ndarray | float) -> np.ndarray | float:
    clipped = np.clip(z, -20.0, 20.0)
    return 1.0 / (1.0 + np.exp(-clipped))


class ContextFeatureExtractor:
    """Membangun vektor konteks numerik 16-dimensi dari embedding BGE-M3 dan gap kompetensi."""

    def __init__(self, embedding_dim: int = 1024, seed: int = 42):
        self.embedding_dim = embedding_dim
        rng = np.random.default_rng(seed)
        raw = rng.standard_normal((embedding_dim, SEMANTIC_PROJ_DIM))
        q, _ = np.linalg.qr(raw)
        self.proj = q[:, :SEMANTIC_PROJ_DIM].astype(np.float32)

    def build_context(
        self,
        *,
        bge_score: float,
        base_rank: int,
        gap: float,
        importance: float,
        scale_max: float,
        book_vec: np.ndarray | None,
        comp_vec: np.ndarray | None,
    ) -> np.ndarray:
        """Menghasilkan vektor konteks berdimensi tetap (CONTEXT_DIM = 16)."""
        score_clipped = float(np.clip(bge_score, 0.0, 1.0))
        gap_norm = float(np.clip(max(gap, 0.0) / max(scale_max, 1e-6), 0.0, 1.0))
        imp_norm = float(np.clip(importance / 5.0, 0.0, 1.0))
        rank_recip = 1.0 / (1.0 + max(base_rank, 1))

        if book_vec is not None and comp_vec is not None and len(book_vec) == self.embedding_dim:
            interaction = book_vec * comp_vec
            proj_vec = interaction @ self.proj
            norm = float(np.linalg.norm(proj_vec))
            if norm > 1e-8:
                proj_vec = proj_vec / norm
        else:
            proj_vec = np.zeros(SEMANTIC_PROJ_DIM, dtype=np.float32)

        core = np.array(
            [
                1.0,
                score_clipped,
                score_clipped - 0.5,
                rank_recip,
                gap_norm,
                imp_norm,
                gap_norm * score_clipped,
            ],
            dtype=np.float64,
        )
        return np.concatenate([core, proj_vec.astype(np.float64)])


class BaseBanditPolicy:
    """Antarmuka dasar kebijakan rekomendasi Contextual Bandit."""

    name: str = "base"

    def score_candidates(
        self, contexts: np.ndarray, base_scores: np.ndarray
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        """Mengembalikan (total_score, predicted_reward, uncertainty_bonus, is_exploratory)."""
        raise NotImplementedError

    def update(self, context: np.ndarray, reward: float) -> None:
        """Memperbarui parameter policy berdasarkan reward aktual/simulasi [0, 1]."""
        raise NotImplementedError

    def state_summary(self) -> dict[str, Any]:
        return {"algorithm": self.name, "updates": 0}


class BaselineBGEM3Policy(BaseBanditPolicy):
    """Baseline non-RL: mengurutkan murni berdasarkan skor semantik BGE-M3 tanpa pembaruan."""

    name = "baseline_bge_m3"

    def __init__(self):
        self.updates = 0
        self.reward_sum = 0.0

    def score_candidates(
        self, contexts: np.ndarray, base_scores: np.ndarray
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        preds = np.clip(base_scores.astype(np.float64), 0.0, 1.0)
        zeros = np.zeros_like(preds)
        flags = np.zeros(len(preds), dtype=bool)
        return preds, preds, zeros, flags

    def update(self, context: np.ndarray, reward: float) -> None:
        # Baseline tanpa RL tidak memperbarui parameter bobot peringkat.
        self.updates += 1
        self.reward_sum += float(reward)

    def state_summary(self) -> dict[str, Any]:
        avg = self.reward_sum / self.updates if self.updates else 0.0
        return {
            "algorithm": self.name,
            "learns_from_feedback": False,
            "updates": self.updates,
            "avg_observed_reward": round(avg, 4),
        }


class LinUCBPolicy(BaseBanditPolicy):
    """LinUCB dengan ridge prior terkalibrasi BGE-M3."""

    name = "linucb"

    def __init__(self, dim: int = CONTEXT_DIM, alpha: float = 0.35, lam: float = 2.0):
        self.dim = dim
        self.alpha = alpha
        self.lam = lam
        self.A = np.eye(dim, dtype=np.float64) * lam
        # Prior mean theta_0 = [0, 1.0, 0, ...] agar cold-start mengikuti skor BGE-M3.
        theta_prior = np.zeros(dim, dtype=np.float64)
        theta_prior[1] = 1.0
        self.b = self.A @ theta_prior
        self.updates = 0
        self.reward_sum = 0.0

    def _theta_and_inv(self) -> tuple[np.ndarray, np.ndarray]:
        a_inv = np.linalg.inv(self.A)
        theta = a_inv @ self.b
        return theta, a_inv

    def score_candidates(
        self, contexts: np.ndarray, base_scores: np.ndarray
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        theta, a_inv = self._theta_and_inv()
        preds = contexts @ theta
        # x^T A^-1 x untuk tiap baris konteks
        quad = np.einsum("ij,jk,ik->i", contexts, a_inv, contexts)
        bonus = self.alpha * np.sqrt(np.maximum(quad, 0.0))
        total = preds + bonus
        flags = bonus > np.maximum(0.08, np.abs(preds) * 0.25)
        return total, np.clip(preds, 0.0, 1.0), bonus, flags

    def update(self, context: np.ndarray, reward: float) -> None:
        x = np.asarray(context, dtype=np.float64)
        self.A += np.outer(x, x)
        self.b += float(reward) * x
        self.updates += 1
        self.reward_sum += float(reward)

    def state_summary(self) -> dict[str, Any]:
        theta, _ = self._theta_and_inv()
        avg = self.reward_sum / self.updates if self.updates else 0.0
        return {
            "algorithm": self.name,
            "learns_from_feedback": True,
            "alpha": self.alpha,
            "updates": self.updates,
            "avg_observed_reward": round(avg, 4),
            "theta_norm": round(float(np.linalg.norm(theta)), 4),
        }


class LinearThompsonSamplingPolicy(BaseBanditPolicy):
    """Linear Thompson Sampling (Bayesian Ridge Posterior Sampling)."""

    name = "thompson_sampling"

    def __init__(self, dim: int = CONTEXT_DIM, v: float = 0.22, lam: float = 2.0, seed: int = 42):
        self.dim = dim
        self.v = v
        self.lam = lam
        self.rng = np.random.default_rng(seed)
        self.A = np.eye(dim, dtype=np.float64) * lam
        theta_prior = np.zeros(dim, dtype=np.float64)
        theta_prior[1] = 1.0
        self.b = self.A @ theta_prior
        self.updates = 0
        self.reward_sum = 0.0

    def _theta_and_inv(self) -> tuple[np.ndarray, np.ndarray]:
        a_inv = np.linalg.inv(self.A)
        theta = a_inv @ self.b
        return theta, a_inv

    def score_candidates(
        self, contexts: np.ndarray, base_scores: np.ndarray
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        theta_mean, a_inv = self._theta_and_inv()
        cov = (self.v ** 2) * a_inv
        cov = 0.5 * (cov + cov.T) + 1e-8 * np.eye(self.dim)
        theta_sample = self.rng.multivariate_normal(theta_mean, cov)
        mean_preds = contexts @ theta_mean
        sampled_scores = contexts @ theta_sample
        diff = sampled_scores - mean_preds
        flags = np.abs(diff) > 0.05
        return sampled_scores, np.clip(mean_preds, 0.0, 1.0), np.abs(diff), flags

    def update(self, context: np.ndarray, reward: float) -> None:
        x = np.asarray(context, dtype=np.float64)
        self.A += np.outer(x, x)
        self.b += float(reward) * x
        self.updates += 1
        self.reward_sum += float(reward)

    def state_summary(self) -> dict[str, Any]:
        theta, _ = self._theta_and_inv()
        avg = self.reward_sum / self.updates if self.updates else 0.0
        return {
            "algorithm": self.name,
            "learns_from_feedback": True,
            "exploration_scale_v": self.v,
            "updates": self.updates,
            "avg_observed_reward": round(avg, 4),
            "theta_norm": round(float(np.linalg.norm(theta)), 4),
        }


class NeuralContextualBanditPolicy(BaseBanditPolicy):
    """Neural Contextual Bandit (2-layer MLP + Replay Buffer + Epsilon-Greedy)."""

    name = "neural_bandit"

    def __init__(
        self,
        dim: int = CONTEXT_DIM,
        hidden_dim: int = 24,
        lr: float = 0.04,
        l2: float = 1e-3,
        epsilon_start: float = 0.16,
        epsilon_min: float = 0.04,
        seed: int = 42,
    ):
        self.dim = dim
        self.hidden_dim = hidden_dim
        self.lr = lr
        self.l2 = l2
        self.epsilon_start = epsilon_start
        self.epsilon_min = epsilon_min
        self.rng = np.random.default_rng(seed)

        self.W1 = self.rng.normal(0.0, np.sqrt(2.0 / dim), size=(dim, hidden_dim))
        self.b1 = np.zeros(hidden_dim, dtype=np.float64)
        self.W2 = self.rng.normal(0.0, np.sqrt(1.0 / hidden_dim), size=(hidden_dim, 1))
        self.b2 = np.zeros(1, dtype=np.float64)
        self.replay: list[tuple[np.ndarray, float]] = []
        self.updates = 0
        self.reward_sum = 0.0

        # Warm-start ringan pada sinyal semantik BGE-M3 agar cold-start tetap stabil.
        self._warm_start_prior()

    def _warm_start_prior(self) -> None:
        synthetic_x = self.rng.uniform(-0.5, 0.5, size=(32, self.dim))
        synthetic_x[:, 0] = 1.0
        synthetic_x[:, 1] = np.linspace(0.25, 0.85, 32)
        synthetic_x[:, 2] = synthetic_x[:, 1] - 0.5
        synthetic_y = np.clip(synthetic_x[:, 1], 0.05, 0.95)
        for _ in range(25):
            self._sgd_step(synthetic_x, synthetic_y, lr=0.05)

    def _forward(self, X: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        z1 = X @ self.W1 + self.b1
        h1 = np.maximum(0.0, z1)
        logits = (h1 @ self.W2 + self.b2).ravel()
        preds = _sigmoid(logits)
        return z1, h1, preds

    def _sgd_step(self, X: np.ndarray, y: np.ndarray, lr: float) -> None:
        n = len(X)
        z1, h1, preds = self._forward(X)
        err = (preds - y) / max(n, 1)  # gradien BCE terhadap logit

        grad_W2 = h1.T @ err[:, None] + self.l2 * self.W2
        grad_b2 = np.array([np.sum(err)], dtype=np.float64)

        dh1 = err[:, None] @ self.W2.T
        dz1 = dh1 * (z1 > 0.0)
        grad_W1 = X.T @ dz1 + self.l2 * self.W1
        grad_b1 = np.sum(dz1, axis=0)

        self.W2 -= lr * np.clip(grad_W2, -1.0, 1.0)
        self.b2 -= lr * np.clip(grad_b2, -1.0, 1.0)
        self.W1 -= lr * np.clip(grad_W1, -1.0, 1.0)
        self.b1 -= lr * np.clip(grad_b1, -1.0, 1.0)

    def current_epsilon(self) -> float:
        return max(self.epsilon_min, self.epsilon_start * (0.985 ** self.updates))

    def score_candidates(
        self, contexts: np.ndarray, base_scores: np.ndarray
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        _, _, preds = self._forward(contexts)
        scores = preds.copy()
        flags = np.zeros(len(preds), dtype=bool)
        bonus = np.zeros(len(preds), dtype=np.float64)
        eps = self.current_epsilon()
        if len(preds) > 1 and self.rng.random() < eps:
            # Pilih salah satu kandidat untuk dieksplorasi ke peringkat teratas
            exp_idx = int(self.rng.integers(0, len(preds)))
            top_val = float(np.max(scores))
            bonus[exp_idx] = max(0.05, (top_val - scores[exp_idx]) + 0.05)
            scores[exp_idx] = top_val + 0.05
            flags[exp_idx] = True
        return scores, preds, bonus, flags

    def update(self, context: np.ndarray, reward: float) -> None:
        x = np.asarray(context, dtype=np.float64)
        self.replay.append((x, float(reward)))
        if len(self.replay) > 256:
            self.replay = self.replay[-256:]

        xs = [x]
        ys = [float(reward)]
        if len(self.replay) > 1:
            sample_n = min(16, len(self.replay))
            idxs = self.rng.choice(len(self.replay), size=sample_n, replace=False)
            for idx in idxs:
                rx, ry = self.replay[int(idx)]
                xs.append(rx)
                ys.append(ry)
        X_batch = np.stack(xs)
        y_batch = np.array(ys, dtype=np.float64)
        for _ in range(4):
            self._sgd_step(X_batch, y_batch, lr=self.lr)
        self.updates += 1
        self.reward_sum += float(reward)

    def state_summary(self) -> dict[str, Any]:
        avg = self.reward_sum / self.updates if self.updates else 0.0
        return {
            "algorithm": self.name,
            "learns_from_feedback": True,
            "hidden_dim": self.hidden_dim,
            "current_epsilon": round(self.current_epsilon(), 4),
            "replay_buffer_size": len(self.replay),
            "updates": self.updates,
            "avg_observed_reward": round(avg, 4),
        }


@dataclass
class PendingRecommendation:
    recommendation_id: str
    algorithm: RLAlgorithm
    competency_id: str
    competency_name: str
    gap: float
    contexts_by_book: dict[str, list[float]]
    base_scores_by_book: dict[str, float]
    created_at: str


class RLLabManager:
    """Orkestrasi RL Lab: inferensi policy, umpan balik anti-duplikat, dan benchmark simulasi."""

    def __init__(
        self,
        recommender: Any,
        *,
        log_path: str | Path = "outputs/rl_feedback_log.jsonl",
        benchmark_csv_path: str | Path = "outputs/rl_benchmark_comparison.csv",
        benchmark_json_path: str | Path = "outputs/rl_benchmark_summary.json",
    ):
        self.recommender = recommender
        self.log_path = Path(log_path)
        self.benchmark_csv_path = Path(benchmark_csv_path)
        self.benchmark_json_path = Path(benchmark_json_path)
        self._lock = RLock()
        self._cat_vectors: np.ndarray | None = None
        self._extractor = ContextFeatureExtractor(embedding_dim=1024, seed=42)
        self.policies: dict[RLAlgorithm, BaseBanditPolicy] = self._new_policies()
        self._pending: dict[str, PendingRecommendation] = {}
        self._submitted_keys: set[tuple[str, str]] = set()
        self._restore_feedback_history()

    def _new_policies(self, seed: int = 42) -> dict[RLAlgorithm, BaseBanditPolicy]:
        return {
            "linucb": LinUCBPolicy(dim=CONTEXT_DIM, alpha=0.35, lam=2.0),
            "thompson_sampling": LinearThompsonSamplingPolicy(dim=CONTEXT_DIM, v=0.22, lam=2.0, seed=seed),
            "neural_bandit": NeuralContextualBanditPolicy(dim=CONTEXT_DIM, hidden_dim=24, lr=0.04, seed=seed),
            "baseline_bge_m3": BaselineBGEM3Policy(),
        }

    def _get_catalog_vectors(self) -> np.ndarray | None:
        if self._cat_vectors is not None:
            return self._cat_vectors
        cat_vec_path = self.recommender.artifact_dir / "catalog_vectors.npy"
        if not cat_vec_path.exists():
            cat_vec_path = self.recommender.artifact_dir / f"{self.recommender.model_name}_books.npy"
        if cat_vec_path.exists():
            self._cat_vectors = np.load(cat_vec_path)
        return self._cat_vectors

    def _book_index_map(self) -> dict[str, int]:
        if self.recommender.catalog is None:
            return {}
        return {str(bid): idx for idx, bid in enumerate(self.recommender.catalog["book_id"])}

    def _comp_vector(self, competency_id: str) -> tuple[int, str, np.ndarray | None]:
        profiles = self.recommender.profiles
        matches = profiles.index[profiles["competency_id"] == str(competency_id)].tolist()
        if not matches:
            raise KeyError(f"ID Kompetensi tidak ditemukan: {competency_id}")
        idx = int(matches[0])
        comp_name = str(profiles.iloc[idx]["competency_name"])
        comp_vecs = getattr(self.recommender, "competency_vectors", None)
        comp_vec = comp_vecs[idx] if comp_vecs is not None and idx < len(comp_vecs) else None
        return idx, comp_name, comp_vec

    def _restore_feedback_history(self) -> None:
        if not self.log_path.exists():
            return
        with self.log_path.open("r", encoding="utf-8") as handle:
            for line in handle:
                line = line.strip()
                if not line:
                    continue
                try:
                    entry = json.loads(line)
                    algo = entry.get("algorithm")
                    ctx = entry.get("context")
                    reward = float(entry.get("reward", 0.0))
                    rec_id = str(entry.get("recommendation_id", ""))
                    book_id = str(entry.get("book_id", ""))
                    if algo in self.policies and isinstance(ctx, list) and len(ctx) == CONTEXT_DIM:
                        self.policies[algo].update(np.array(ctx, dtype=np.float64), reward)
                    if rec_id and book_id:
                        self._submitted_keys.add((rec_id, book_id))
                except Exception:
                    continue

    def reset(self) -> dict[str, Any]:
        """Mengatur ulang bobot seluruh policy RL dan menghapus log feedback lokal."""
        with self._lock:
            self.policies = self._new_policies()
            self._pending.clear()
            self._submitted_keys.clear()
            if self.log_path.exists():
                self.log_path.unlink()
            return self.status()

    def status(self) -> dict[str, Any]:
        with self._lock:
            return {
                "status": "success",
                "context_dimension": CONTEXT_DIM,
                "total_feedback_events": len(self._submitted_keys),
                "policies": {k: p.state_summary() for k, p in self.policies.items()},
            }

    def recent_feedback(self, limit: int = 25) -> list[dict[str, Any]]:
        """Mengambil daftar event feedback rating RL terbaru tanpa mengekspos vektor internal."""
        with self._lock:
            if not self.log_path.exists():
                return []
            events: list[dict[str, Any]] = []
            for raw_line in self.log_path.read_text(encoding="utf-8").splitlines():
                line = raw_line.strip()
                if not line:
                    continue
                try:
                    entry = json.loads(line)
                    events.append(
                        {
                            "timestamp": entry.get("timestamp"),
                            "recommendation_id": entry.get("recommendation_id"),
                            "algorithm": entry.get("algorithm", "linucb"),
                            "competency_id": entry.get("competency_id"),
                            "competency_name": entry.get("competency_name"),
                            "book_id": entry.get("book_id"),
                            "rating": entry.get("rating"),
                            "reward": entry.get("reward"),
                            "user_id": entry.get("user_id", "anonymous"),
                        }
                    )
                except Exception:
                    continue
            return list(reversed(events[-max(1, limit):]))

    def record_direct_rating(
        self,
        *,
        competency_id: str,
        book_id: str,
        rating: int,
        current_level: float = 1.0,
        required_level: float = 4.0,
        importance: float = 4.0,
        scale_max: float = 5.0,
        user_id: str | None = None,
        algorithm: RLAlgorithm = "linucb",
    ) -> dict[str, Any]:
        """Mencatat rating 1-5 langsung dari dashboard/simulasi karyawan dan memperbarui policy RL."""
        if algorithm not in self.policies:
            raise ValueError(f"Algoritma RL tidak dikenal: {algorithm}")
        if not 1 <= int(rating) <= 5:
            raise ValueError("Rating harus bernilai 1 sampai 5")

        bid = str(book_id)
        rec_id = f"direct-{user_id or 'anon'}-{competency_id}"
        key = (rec_id, bid)

        _, comp_name, comp_vec = self._comp_vector(competency_id)
        cat_vecs = self._get_catalog_vectors()
        book_idx_map = self._book_index_map()
        row_idx = book_idx_map.get(bid)
        if row_idx is None:
            raise RecommendationNotFoundError(f"Buku '{bid}' tidak ditemukan di katalog.")
        book_vec = cat_vecs[row_idx] if cat_vecs is not None and row_idx < len(cat_vecs) else None
        bge_score = float(np.dot(book_vec, comp_vec)) if book_vec is not None else 0.5
        gap = max(float(required_level) - float(current_level), 0.0)
        ctx = self._extractor.build_context(
            bge_score=bge_score,
            base_rank=1,
            gap=gap,
            importance=importance,
            scale_max=scale_max,
            book_vec=book_vec,
            comp_vec=comp_vec,
        )
        ctx_list = [round(float(v), 6) for v in ctx]
        reward = round((float(rating) - 1.0) / 4.0, 4)

        with self._lock:
            if key in self._submitted_keys:
                raise DuplicateFeedbackError(
                    f"Rating Anda untuk buku '{bid}' pada kompetensi '{competency_id}' sudah tercatat."
                )
            policy = self.policies[algorithm]
            policy.update(ctx, reward)
            self._submitted_keys.add(key)

            event = {
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "recommendation_id": rec_id,
                "algorithm": algorithm,
                "competency_id": competency_id,
                "competency_name": comp_name,
                "book_id": bid,
                "rating": int(rating),
                "reward": reward,
                "user_id": user_id or "anonymous",
                "is_simulated_reward": False,
                "context": ctx_list,
            }
            self.log_path.parent.mkdir(parents=True, exist_ok=True)
            with self.log_path.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(event, ensure_ascii=False) + "\n")

            return {
                "status": "success",
                "message": f"Terima kasih! Rating {rating}/5 disimpan dan memperbarui bobot RL ({algorithm}).",
                "algorithm": algorithm,
                "competency_id": competency_id,
                "competency_name": comp_name,
                "book_id": bid,
                "rating": int(rating),
                "reward": reward,
                "total_feedback_events": len(self._submitted_keys),
                "policy_state": policy.state_summary(),
            }

    def recommend(
        self,
        *,
        competency_id: str,
        algorithm: RLAlgorithm = "linucb",
        current_level: float = 2.0,
        required_level: float = 4.0,
        importance: float = 4.0,
        scale_max: float = 5.0,
        top_k: int = 10,
        categories: list[str] | None = None,
    ) -> dict[str, Any]:
        """Menghasilkan Top-K rekomendasi buku dengan policy RL pilihan dari kandidat BGE-M3."""
        if algorithm not in self.policies:
            raise ValueError(f"Algoritma RL tidak dikenal: {algorithm}")
        if not 0.0 <= current_level <= scale_max or not 0.0 <= required_level <= scale_max:
            raise ValueError(f"Skor kompetensi harus dalam rentang 0 sampai {scale_max}")
        gap = max(required_level - current_level, 0.0)

        _, comp_name, comp_vec = self._comp_vector(competency_id)
        candidate_pool = max(30, top_k * 3)
        base_books = self.recommender.recommend_books_for_competency(
            competency_id, top_k=candidate_pool, categories=categories
        )
        if not base_books:
            return {
                "status": "success",
                "recommendation_id": None,
                "algorithm": algorithm,
                "competency_id": competency_id,
                "competency_name": comp_name,
                "gap": round(gap, 4),
                "total_books": 0,
                "books": [],
            }

        cat_vecs = self._get_catalog_vectors()
        book_idx_map = self._book_index_map()
        catalog_df = self.recommender.catalog

        contexts = []
        base_scores = []
        enriched_candidates = []
        for rank_idx, b in enumerate(base_books, start=1):
            bid = str(b["book_id"])
            row_idx = book_idx_map.get(bid)
            book_vec = (
                cat_vecs[row_idx]
                if cat_vecs is not None and row_idx is not None and row_idx < len(cat_vecs)
                else None
            )
            abstrak = (
                str(catalog_df.iloc[row_idx].get("abstrak", ""))
                if catalog_df is not None and row_idx is not None
                else ""
            )
            ctx = self._extractor.build_context(
                bge_score=float(b["score"]),
                base_rank=rank_idx,
                gap=gap,
                importance=importance,
                scale_max=scale_max,
                book_vec=book_vec,
                comp_vec=comp_vec,
            )
            contexts.append(ctx)
            base_scores.append(float(b["score"]))
            enriched_candidates.append({**b, "abstrak": abstrak, "kompetensi": comp_name})

        X = np.stack(contexts)
        base_arr = np.array(base_scores, dtype=np.float64)

        with self._lock:
            policy = self.policies[algorithm]
            total_scores, pred_rewards, bonuses, exp_flags = policy.score_candidates(X, base_arr)
            order = np.argsort(-total_scores, kind="stable")[:top_k]

            rec_id = f"rl-{uuid.uuid4().hex[:12]}"
            contexts_by_book: dict[str, list[float]] = {}
            base_by_book: dict[str, float] = {}
            selected = []
            for rank, idx in enumerate(order, start=1):
                cand = enriched_candidates[int(idx)]
                bid = str(cand["book_id"])
                contexts_by_book[bid] = [round(float(v), 6) for v in X[int(idx)]]
                base_by_book[bid] = float(base_arr[int(idx)])
                selected.append(
                    {
                        "rank": rank,
                        "book_id": bid,
                        "judul": cand["judul"],
                        "author": cand["author"],
                        "tahun": cand["tahun"],
                        "kategori": cand["kategori"],
                        "abstrak": cand["abstrak"],
                        "kompetensi": comp_name,
                        "competency_id": competency_id,
                        "bge_m3_score": round(float(base_arr[int(idx)]), 4),
                        "predicted_reward": round(float(pred_rewards[int(idx)]), 4),
                        "uncertainty_bonus": round(float(bonuses[int(idx)]), 4),
                        "policy_score": round(float(total_scores[int(idx)]), 4),
                        "is_exploratory": bool(exp_flags[int(idx)]),
                        "algorithm": algorithm,
                    }
                )

            # Simpan konteks kandidat agar feedback bisa langsung memperbarui policy
            self._pending[rec_id] = PendingRecommendation(
                recommendation_id=rec_id,
                algorithm=algorithm,
                competency_id=competency_id,
                competency_name=comp_name,
                gap=round(gap, 4),
                contexts_by_book=contexts_by_book,
                base_scores_by_book=base_by_book,
                created_at=datetime.now(timezone.utc).isoformat(),
            )
            if len(self._pending) > 500:
                oldest_key = next(iter(self._pending))
                del self._pending[oldest_key]

            return {
                "status": "success",
                "recommendation_id": rec_id,
                "algorithm": algorithm,
                "competency_id": competency_id,
                "competency_name": comp_name,
                "gap": round(gap, 4),
                "total_books": len(selected),
                "policy_state": policy.state_summary(),
                "books": selected,
            }

    def submit_feedback(
        self,
        *,
        recommendation_id: str,
        book_id: str,
        rating: int,
        user_id: str | None = None,
    ) -> dict[str, Any]:
        """Menerima rating 1-5 dari pengguna, mencegah feedback ganda, dan memperbarui policy RL."""
        if not 1 <= int(rating) <= 5:
            raise ValueError("Rating harus bernilai 1 sampai 5")
        bid = str(book_id)
        key = (recommendation_id, bid)
        reward = round((float(rating) - 1.0) / 4.0, 4)

        with self._lock:
            if key in self._submitted_keys:
                raise DuplicateFeedbackError(
                    f"Feedback ganda ditolak untuk recommendation_id='{recommendation_id}' dan book_id='{bid}'."
                )
            pending = self._pending.get(recommendation_id)
            if pending is None:
                raise RecommendationNotFoundError(
                    f"recommendation_id tidak ditemukan atau kedaluwarsa: {recommendation_id}"
                )
            ctx_list = pending.contexts_by_book.get(bid)
            if ctx_list is None:
                raise RecommendationNotFoundError(
                    f"Buku '{bid}' tidak termasuk dalam hasil rekomendasi '{recommendation_id}'."
                )

            policy = self.policies[pending.algorithm]
            policy.update(np.array(ctx_list, dtype=np.float64), reward)
            self._submitted_keys.add(key)

            event = {
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "recommendation_id": recommendation_id,
                "algorithm": pending.algorithm,
                "competency_id": pending.competency_id,
                "competency_name": pending.competency_name,
                "book_id": bid,
                "rating": int(rating),
                "reward": reward,
                "user_id": user_id or "anonymous",
                "is_simulated_reward": False,
                "context": ctx_list,
            }
            self.log_path.parent.mkdir(parents=True, exist_ok=True)
            with self.log_path.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(event, ensure_ascii=False) + "\n")

            return {
                "status": "success",
                "message": f"Policy '{pending.algorithm}' berhasil diperbarui berdasarkan feedback.",
                "algorithm": pending.algorithm,
                "recommendation_id": recommendation_id,
                "book_id": bid,
                "rating": int(rating),
                "reward": reward,
                "is_simulated_reward": False,
                "policy_state": policy.state_summary(),
            }

    def run_comparative_benchmark(
        self,
        *,
        competency_ids: list[str] | None = None,
        n_rounds: int = 80,
        candidate_pool: int = 20,
        seed: int = 42,
    ) -> dict[str, Any]:
        """Menjalankan benchmark simulasi terkontrol untuk 4 kebijakan:
        LinUCB, Linear Thompson Sampling, Neural Contextual Bandit (epsilon-greedy),
        dan Baseline BGE-M3 tanpa RL.

        Seluruh algoritma menerima urutan skenario gap, kandidat buku, dan oracle reward
        simulasi yang identik agar perbandingan adil dan dapat direproduksi.
        """
        if n_rounds < 10 or n_rounds > 500:
            raise ValueError("n_rounds harus berada di rentang 10..500")

        comp_list = competency_ids or ["C023", "C065", "C066", "C057", "C038"]
        valid_comps = [
            cid for cid in comp_list
            if cid in set(self.recommender.profiles["competency_id"].astype(str))
        ]
        if not valid_comps:
            valid_comps = self.recommender.profiles["competency_id"].astype(str).head(5).tolist()

        cat_vecs = self._get_catalog_vectors()
        book_idx_map = self._book_index_map()

        # Precompute pool kandidat & konteks per kompetensi
        pools: dict[str, tuple[np.ndarray, np.ndarray]] = {}
        for cid in valid_comps:
            _, _, comp_vec = self._comp_vector(cid)
            cands = self.recommender.recommend_books_for_competency(cid, top_k=candidate_pool)
            if not cands:
                continue
            ctxs = []
            bscores = []
            for rank_idx, b in enumerate(cands, start=1):
                row_idx = book_idx_map.get(str(b["book_id"]))
                bvec = (
                    cat_vecs[row_idx]
                    if cat_vecs is not None and row_idx is not None and row_idx < len(cat_vecs)
                    else None
                )
                ctxs.append(
                    self._extractor.build_context(
                        bge_score=float(b["score"]),
                        base_rank=rank_idx,
                        gap=2.0,
                        importance=4.0,
                        scale_max=5.0,
                        book_vec=bvec,
                        comp_vec=comp_vec,
                    )
                )
                bscores.append(float(b["score"]))
            pools[cid] = (np.stack(ctxs), np.array(bscores, dtype=np.float64))

        # Oracle preferensi simulasi tersembunyi di ruang fitur semantik (konsisten untuk ke-4 algoritma)
        oracle_rng = np.random.default_rng(seed)
        oracle_weights = np.zeros(CONTEXT_DIM, dtype=np.float64)
        oracle_weights[1] = 0.55
        oracle_weights[4] = 0.15
        oracle_weights[7:] = oracle_rng.normal(0.0, 0.38, size=SEMANTIC_PROJ_DIM)

        # Generate urutan ronde + noise identik
        round_comps = [valid_comps[i % len(valid_comps)] for i in range(n_rounds)]
        round_noises = oracle_rng.normal(0.0, 0.02, size=n_rounds)

        sim_policies = self._new_policies(seed=seed)
        results = []
        learning_curves: dict[str, list[dict[str, float | int]]] = {}
        checkpoint_step = max(1, n_rounds // 8)

        for algo in SUPPORTED_RL_ALGORITHMS:
            policy = sim_policies[algo]
            cum_reward = 0.0
            cum_pseudo_regret = 0.0
            rewards_trace = []
            curve_points: list[dict[str, float | int]] = []
            t0 = time.perf_counter()

            for step_idx in range(n_rounds):
                cid = round_comps[step_idx]
                X, base_arr = pools[cid]
                true_expected = np.asarray(_sigmoid(X @ oracle_weights - 0.15), dtype=np.float64)
                optimal_expected = float(np.max(true_expected))

                scores, _, _, _ = policy.score_candidates(X, base_arr)
                chosen_idx = int(np.argmax(scores))

                observed_reward = float(np.clip(true_expected[chosen_idx] + round_noises[step_idx], 0.0, 1.0))
                pseudo_regret = max(0.0, optimal_expected - float(true_expected[chosen_idx]))

                if algo != "baseline_bge_m3":
                    policy.update(X[chosen_idx], observed_reward)

                cum_reward += observed_reward
                cum_pseudo_regret += pseudo_regret
                rewards_trace.append(observed_reward)

                round_no = step_idx + 1
                if round_no % checkpoint_step == 0 or round_no == n_rounds:
                    win = rewards_trace[max(0, round_no - checkpoint_step):]
                    curve_points.append(
                        {
                            "round": round_no,
                            "cumulative_avg_reward": round(cum_reward / round_no, 4),
                            "window_avg_reward": round(float(np.mean(win)), 4),
                        }
                    )

            learning_curves[algo] = curve_points
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            tail_window = rewards_trace[max(0, n_rounds - 20):]
            results.append(
                {
                    "algorithm": algo,
                    "is_rl": algo != "baseline_bge_m3",
                    "rounds": n_rounds,
                    "cumulative_reward": round(cum_reward, 4),
                    "average_reward": round(cum_reward / n_rounds, 4),
                    "final_20_avg_reward": round(float(np.mean(tail_window)), 4),
                    "cumulative_pseudo_regret": round(cum_pseudo_regret, 4),
                    "avg_step_latency_ms": round(elapsed_ms / n_rounds, 4),
                    "total_time_ms": round(elapsed_ms, 2),
                }
            )

        results.sort(key=lambda r: -r["average_reward"])

        self.benchmark_csv_path.parent.mkdir(parents=True, exist_ok=True)
        pd.DataFrame(results).to_csv(self.benchmark_csv_path, index=False, encoding="utf-8-sig")

        summary = {
            "status": "success",
            "evaluation_scope": "SIMULASI_TERKONTROL",
            "is_simulated_reward": True,
            "seed": seed,
            "rounds": n_rounds,
            "competencies_tested": list(pools.keys()),
            "results": results,
            "learning_curves": learning_curves,
            "disclaimer": (
                "Evaluasi benchmark menggunakan reward simulasi pada skenario terkontrol "
                "agar perbandingan LinUCB, Linear Thompson Sampling, Neural Bandit, dan "
                "Baseline BGE-M3 tanpa RL berlangsung adil dan dapat direproduksi. "
                "Bukan merupakan log interaksi pengguna nyata BPJS Kesehatan."
            ),
        }
        with self.benchmark_json_path.open("w", encoding="utf-8") as f:
            json.dump(summary, f, indent=2, ensure_ascii=False)
        return summary
