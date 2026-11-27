"""
StoryEmb Sidecar — Local narrative embedding server with persistent library.

Loads the StoryEmb model (uhhlt/story-emb, based on e5-mistral-7b-instruct)
and serves embeddings via FastAPI on localhost:8200.

Includes a persistent vector library backed by index.json + vectors.npy for
storing and searching narrative embeddings (e.g. TRIPOD screenplays).

Usage:
    pip install -r requirements.txt
    python server.py
"""

import os
import json
import logging
import pathlib
import time
from contextlib import asynccontextmanager
from typing import Optional

import torch
import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from transformers import AutoModel, AutoTokenizer

# ── Config ──
MODEL_ID = os.environ.get("STORYEMB_MODEL", "uhhlt/story-emb")
HOST = os.environ.get("STORYEMB_HOST", "0.0.0.0")
PORT = int(os.environ.get("STORYEMB_PORT", "8200"))
TASK_PREFIX = "Retrieve stories with a similar narrative to the given story: "

logger = logging.getLogger("storyemb")
logging.basicConfig(level=logging.INFO)

# ── Global model state ──
model: Optional[AutoModel] = None
tokenizer: Optional[AutoTokenizer] = None
device: Optional[torch.device] = None
embedding_dim: int = 0

# ── Global library state ──
LIBRARY_DIR = pathlib.Path(__file__).parent / "library"
INDEX_PATH = LIBRARY_DIR / "index.json"
VECTORS_PATH = LIBRARY_DIR / "vectors.npy"

library_index: list[dict] = []
library_vectors: Optional[np.ndarray] = None
last_ingest_time: Optional[str] = None


# ── Library Persistence ──

def load_library():
    """Load library index and vectors from disk."""
    global library_index, library_vectors, last_ingest_time
    LIBRARY_DIR.mkdir(exist_ok=True)
    if INDEX_PATH.exists():
        library_index = json.loads(INDEX_PATH.read_text())
    if VECTORS_PATH.exists():
        library_vectors = np.load(str(VECTORS_PATH))
    logger.info(f"Library loaded: {len(library_index)} entries")


def save_library():
    """Persist library index and vectors to disk."""
    global last_ingest_time
    LIBRARY_DIR.mkdir(exist_ok=True)
    INDEX_PATH.write_text(json.dumps(library_index, indent=2))
    if library_vectors is not None:
        np.save(str(VECTORS_PATH), library_vectors)
    last_ingest_time = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    logger.info(f"Library saved: {len(library_index)} entries")


def build_embedding_text(title: str, genres: list[str], keywords: list[str], synopsis: str) -> str:
    """Build multi-field text for embedding — title + genres + keywords + synopsis."""
    parts = []
    parts.append(f"TITLE: {title}")
    if genres:
        parts.append(f"GENRES: {', '.join(genres)}")
    if keywords:
        parts.append(f"KEYWORDS: {', '.join(keywords[:10])}")
    parts.append(f"SYNOPSIS: {synopsis}")
    return "\n".join(parts)


# ── Lifespan ──

@asynccontextmanager
async def lifespan(app: FastAPI):
    """Load model and library on startup, clean up on shutdown."""
    global model, tokenizer, device, embedding_dim

    logger.info(f"Loading StoryEmb model: {MODEL_ID}")
    logger.info(f"Device detection: CUDA={torch.cuda.is_available()}, MPS={torch.backends.mps.is_available()}")

    if torch.cuda.is_available():
        device = torch.device("cuda")
    elif torch.backends.mps.is_available():
        device = torch.device("mps")
    else:
        device = torch.device("cpu")

    logger.info(f"Using device: {device}")
    
    tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
    model = AutoModel.from_pretrained(
        MODEL_ID,
        torch_dtype=torch.float16 if device.type != "cpu" else torch.float32,
    ).to(device)
    model.eval()

    # Determine embedding dimension with a test forward pass
    with torch.no_grad():
        test_input = tokenizer("test", return_tensors="pt", padding=True, truncation=True, max_length=512).to(device)
        test_output = model(**test_input)
        embedding_dim = test_output.last_hidden_state.shape[-1]

    logger.info(f"Model loaded. Embedding dim: {embedding_dim}, dtype: {model.dtype}")

    # Load persistent library
    load_library()

    yield
    # Cleanup
    del model, tokenizer
    torch.cuda.empty_cache() if torch.cuda.is_available() else None


app = FastAPI(title="StoryEmb Sidecar", lifespan=lifespan)

# Allow Next.js dev server to call us
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:3001"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Request / Response Models ──

class EmbedRequest(BaseModel):
    text: str
    use_prefix: bool = True  # prepend the StoryEmb task prefix

class EmbedResponse(BaseModel):
    embedding: list[float]
    dim: int

class BatchEmbedRequest(BaseModel):
    texts: list[str]
    use_prefix: bool = True

class BatchEmbedResponse(BaseModel):
    embeddings: list[list[float]]
    dim: int
    count: int

class SearchRequest(BaseModel):
    query: list[float]
    candidates: list[list[float]]
    top_k: int = 3

class SearchResponse(BaseModel):
    results: list[dict]  # [{index: int, score: float}]

class HealthResponse(BaseModel):
    status: str
    model: str
    device: str
    embedding_dim: int
    library_count: int


# ── Library Models ──

class IngestRequest(BaseModel):
    id: str
    title: str
    text: str  # embedding source (synopsis)
    year: int = 0
    imdb_score: float = 0.0
    genres: list[str] = []
    keywords: list[str] = []
    turning_points: list[int] = []
    total_scenes: int = 0

class IngestBatchRequest(BaseModel):
    documents: list[IngestRequest]

class LibrarySearchRequest(BaseModel):
    query: str
    top_k: int = 5
    diversify: bool = True

class LibrarySearchResult(BaseModel):
    id: str
    title: str
    score: float
    year: int
    genres: list[str]
    keywords: list[str]
    turning_points: list[int]
    turning_points_normalized: list[float]

class LibrarySearchResponse(BaseModel):
    results: list[LibrarySearchResult]
    query_embedding_dim: int

class LibraryStatsResponse(BaseModel):
    count: int
    embedding_dim: int
    last_ingest: Optional[str]


# ── Embedding Logic ──

def embed_text(text: str, use_prefix: bool = True) -> np.ndarray:
    """Embed a single text using StoryEmb (e5-mistral last-token pooling)."""
    if model is None or tokenizer is None:
        raise RuntimeError("Model not loaded")

    input_text = (TASK_PREFIX + text) if use_prefix else text
    tokens = tokenizer(
        input_text,
        return_tensors="pt",
        padding=True,
        truncation=True,
        max_length=4096,
    ).to(device)

    with torch.no_grad():
        output = model(**tokens)
    
    # e5-mistral uses last-token pooling
    last_token_emb = output.last_hidden_state[:, -1, :]
    # Normalize to unit vector
    normalized = torch.nn.functional.normalize(last_token_emb, p=2, dim=1)
    return normalized.squeeze().cpu().float().numpy()


def embed_batch(texts: list[str], use_prefix: bool = True) -> list[np.ndarray]:
    """Embed multiple texts. Processes one at a time to avoid OOM on large sequences."""
    return [embed_text(t, use_prefix) for t in texts]


# ── Core API Routes ──

@app.get("/health", response_model=HealthResponse)
async def health():
    return HealthResponse(
        status="ok" if model is not None else "loading",
        model=MODEL_ID,
        device=str(device) if device else "none",
        embedding_dim=embedding_dim,
        library_count=len(library_index),
    )


@app.post("/embed", response_model=EmbedResponse)
async def embed(req: EmbedRequest):
    if model is None:
        raise HTTPException(503, "Model still loading")
    
    try:
        vec = embed_text(req.text, req.use_prefix)
        return EmbedResponse(
            embedding=vec.tolist(),
            dim=len(vec),
        )
    except Exception as e:
        logger.error(f"Embedding failed: {e}")
        raise HTTPException(500, str(e))


@app.post("/embed-batch", response_model=BatchEmbedResponse)
async def embed_batch_route(req: BatchEmbedRequest):
    if model is None:
        raise HTTPException(503, "Model still loading")
    
    try:
        vecs = embed_batch(req.texts, req.use_prefix)
        return BatchEmbedResponse(
            embeddings=[v.tolist() for v in vecs],
            dim=embedding_dim,
            count=len(vecs),
        )
    except Exception as e:
        logger.error(f"Batch embedding failed: {e}")
        raise HTTPException(500, str(e))


@app.post("/search", response_model=SearchResponse)
async def search(req: SearchRequest):
    """Find top-K most similar candidates by cosine similarity."""
    query = np.array(req.query, dtype=np.float32)
    query_norm = query / (np.linalg.norm(query) + 1e-8)

    scored = []
    for i, cand in enumerate(req.candidates):
        cand_vec = np.array(cand, dtype=np.float32)
        cand_norm = cand_vec / (np.linalg.norm(cand_vec) + 1e-8)
        score = float(np.dot(query_norm, cand_norm))
        scored.append({"index": i, "score": score})

    scored.sort(key=lambda x: x["score"], reverse=True)
    return SearchResponse(results=scored[:req.top_k])


# ── Library API Routes ──

@app.post("/library/ingest")
async def library_ingest(req: IngestRequest):
    """Ingest a single document into the persistent library."""
    global library_index, library_vectors

    if model is None:
        raise HTTPException(503, "Model still loading")

    # Dedup check
    existing_ids = {e["id"] for e in library_index}
    if req.id in existing_ids:
        return {"status": "skipped", "reason": "already exists", "id": req.id}

    # Embed with multi-field text
    text = build_embedding_text(req.title, req.genres, req.keywords, req.text)
    vec = embed_text(text, use_prefix=True)

    # Normalize turning points
    tp_norm = [tp / req.total_scenes for tp in req.turning_points] if req.total_scenes > 0 else []

    # Append to index
    entry = {
        "id": req.id,
        "title": req.title,
        "year": req.year,
        "imdb_score": req.imdb_score,
        "genres": req.genres,
        "keywords": req.keywords,
        "turning_points": req.turning_points,
        "turning_points_normalized": [round(t, 4) for t in tp_norm],
        "total_scenes": req.total_scenes,
        "vector_index": len(library_index),
    }
    library_index.append(entry)

    # Append to vectors
    vec_2d = vec.reshape(1, -1)
    if library_vectors is None:
        library_vectors = vec_2d
    else:
        library_vectors = np.vstack([library_vectors, vec_2d])

    save_library()
    return {"status": "ok", "id": req.id, "vector_index": entry["vector_index"]}


@app.post("/library/ingest-batch")
async def library_ingest_batch(req: IngestBatchRequest):
    """Ingest multiple documents into the persistent library."""
    global library_index, library_vectors

    if model is None:
        raise HTTPException(503, "Model still loading")

    existing_ids = {e["id"] for e in library_index}
    ingested = []
    skipped = []

    for doc in req.documents:
        if doc.id in existing_ids:
            skipped.append(doc.id)
            continue

        text = build_embedding_text(doc.title, doc.genres, doc.keywords, doc.text)
        vec = embed_text(text, use_prefix=True)
        tp_norm = [tp / doc.total_scenes for tp in doc.turning_points] if doc.total_scenes > 0 else []

        entry = {
            "id": doc.id,
            "title": doc.title,
            "year": doc.year,
            "imdb_score": doc.imdb_score,
            "genres": doc.genres,
            "keywords": doc.keywords,
            "turning_points": doc.turning_points,
            "turning_points_normalized": [round(t, 4) for t in tp_norm],
            "total_scenes": doc.total_scenes,
            "vector_index": len(library_index),
        }
        library_index.append(entry)
        existing_ids.add(doc.id)

        vec_2d = vec.reshape(1, -1)
        if library_vectors is None:
            library_vectors = vec_2d
        else:
            library_vectors = np.vstack([library_vectors, vec_2d])

        ingested.append(doc.id)
        logger.info(f"[{len(ingested)}/{len(req.documents)}] Ingested {doc.title}")

    save_library()
    return {
        "status": "ok",
        "ingested": len(ingested),
        "skipped": len(skipped),
        "skipped_ids": skipped,
    }


@app.post("/library/search", response_model=LibrarySearchResponse)
async def library_search(req: LibrarySearchRequest):
    """Search the persistent library with hybrid cosine + keyword scoring."""
    if model is None:
        raise HTTPException(503, "Model still loading")
    if library_vectors is None or len(library_index) == 0:
        return LibrarySearchResponse(results=[], query_embedding_dim=embedding_dim)

    # Embed query
    query_vec = embed_text(req.query, use_prefix=True)
    query_norm = query_vec / (np.linalg.norm(query_vec) + 1e-8)

    # Cosine similarity via matrix multiply (fast)
    lib_norms = library_vectors / (np.linalg.norm(library_vectors, axis=1, keepdims=True) + 1e-8)
    cosine_scores = lib_norms @ query_norm  # shape: (N,)

    # Keyword overlap boost
    query_words = set(req.query.lower().split())
    scored = []
    for i, entry in enumerate(library_index):
        kw_set = set(k.lower() for k in entry.get("keywords", []))
        kw_overlap = len(query_words & kw_set) / max(len(query_words), 1)
        hybrid_score = 0.7 * float(cosine_scores[i]) + 0.3 * kw_overlap
        scored.append((i, hybrid_score))

    scored.sort(key=lambda x: x[1], reverse=True)

    # Genre diversity filter
    results = []
    if req.diversify:
        seen_genre_sets: set[tuple] = set()
        for idx, score in scored:
            entry = library_index[idx]
            genre_key = tuple(sorted(entry.get("genres", [])))
            if genre_key in seen_genre_sets and len(results) >= 3:
                continue  # allow first 3 freely, then enforce diversity
            seen_genre_sets.add(genre_key)
            results.append(LibrarySearchResult(
                id=entry["id"],
                title=entry["title"],
                score=round(score, 4),
                year=entry.get("year", 0),
                genres=entry.get("genres", []),
                keywords=entry.get("keywords", [])[:5],
                turning_points=entry.get("turning_points", []),
                turning_points_normalized=entry.get("turning_points_normalized", []),
            ))
            if len(results) >= req.top_k:
                break
    else:
        for idx, score in scored[:req.top_k]:
            entry = library_index[idx]
            results.append(LibrarySearchResult(
                id=entry["id"],
                title=entry["title"],
                score=round(score, 4),
                year=entry.get("year", 0),
                genres=entry.get("genres", []),
                keywords=entry.get("keywords", [])[:5],
                turning_points=entry.get("turning_points", []),
                turning_points_normalized=entry.get("turning_points_normalized", []),
            ))

    return LibrarySearchResponse(results=results, query_embedding_dim=embedding_dim)


@app.get("/library/stats", response_model=LibraryStatsResponse)
async def library_stats():
    """Get library statistics."""
    return LibraryStatsResponse(
        count=len(library_index),
        embedding_dim=embedding_dim,
        last_ingest=last_ingest_time,
    )


@app.get("/library/{doc_id}")
async def library_get(doc_id: str):
    """Retrieve a single library entry by ID."""
    for entry in library_index:
        if entry["id"] == doc_id:
            return entry
    raise HTTPException(404, f"Document {doc_id} not found")


if __name__ == "__main__":
    import uvicorn
    logger.info(f"Starting StoryEmb sidecar on {HOST}:{PORT}")
    uvicorn.run(app, host=HOST, port=PORT)
