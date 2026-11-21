import type { Lesson } from "./curriculum";
import { lesson22Sections } from "./lesson-2-2-sections";

export const lesson22: Lesson = {
  "phase_id": 2,
  "module_id": "2.2",
  "title": "RAG, Embeddings, and Retrieval",
  "status": "draft",
  "version": "1.0.0-imported",
  "estimated_duration": 50,
  "listening_duration": "25–30 minutes (supplied estimate; not a measured recording)",
  "source": {
    "filename": "Lesson 2.2 — complete message supplied 2026-10-23",
    "sha256": "99aa99afb56a5dfbe71ba3c2dc306bd4d98d550c7c21b1189d2c95bc5af6756a",
    "original_url": "/academy/lectures/2.2-supplied.txt",
    "review_notes": [
      "Canonical sequence correction: this is module 2.2, Phase 2 lesson 2, and lesson 6 of 32 overall. The supplied header says Lesson 2 of 32; the normalized source archive retains that wording for traceability.",
      "All supplied prose and Parts 1–18 plus the final ungraded question are preserved. Code fences/spacing, invisible link artifacts and the cosine formula's plain-text notation are normalized. The archive is not a byte-for-byte chat export. Visuals, objectives, vocabulary, lab instructions and mechanism questions are separately added teaching aids.",
      "Verified Python behavior: the supplied TF-IDF query produces four zero scores because the default tokenizer finds no shared terms. Isolated and isolation are different tokens. All-zero output ordering is a stable tie, not relevance. The browser lab reproduces that baseline and lets you change vocabulary and fit strategy.",
      "The supplied vectorizer fits documents plus the query. A reusable index normally fits documents once, then transforms queries in that vocabulary; the browser toggle compares both. TF-IDF vectors are numerical lexical features, not learned semantic embeddings.",
      "The movable 2D vectors are hand-assigned coordinates, not projections of a real embedding model. Cosine is undefined for zero-length vectors and is not a calibrated probability. Neither visual changes model parameters.",
      "RAG inference need not update weights, but retrieval-augmented systems can be trained. The Lewis paper includes fine-tuning; do not infer that all RAG systems are permanently frozen. External-memory adaptation can count as system-level learning if the mechanism and evaluation are specified.",
      "FAISS is a vector-similarity search library, not a complete database service. Project permissions and authoritative-version constraints must be enforced by application code; relevance scores or rerankers are not authorization checks. These lessons add no production database.",
      "The final artistic question remains ungraded. Additional scored questions concern mechanisms only. Source code, toy metrics and hypothetical camera choices are not empirical evidence of improved artistic judgment."
    ]
  },
  "learning_objectives": [
    "Trace indexing, query retrieval, evidence selection, active context and generation as separate operations.",
    "Compute cosine similarity and distinguish lexical TF-IDF from learned embeddings.",
    "Identify chunking, superseded-instruction, ranking and authority failures.",
    "Separate retrieval gains from abstraction, transfer and weight changes."
  ],
  "prerequisites": [
    "Lesson 2.1 — The Memory Taxonomy",
    "Browser exercises need no API key, Python installation or GPU"
  ],
  "vocabulary": [
    {
      "term": "RAG",
      "definition": "Retrieving external evidence and supplying it to a generator; inference need not change model parameters."
    },
    {
      "term": "Embedding",
      "definition": "A numerical representation; learned semantic embeddings can relate different vocabulary, but similarity is not artistic judgment."
    },
    {
      "term": "Cosine similarity",
      "definition": "Dot product divided by vector lengths; measures direction, not a calibrated probability, and is undefined for a zero vector."
    },
    {
      "term": "Chunk",
      "definition": "A searchable unit of source material that should retain context, provenance and decision status."
    },
    {
      "term": "Index",
      "definition": "A search structure associated with stored records; distinct from records and model weights."
    },
    {
      "term": "Hybrid retrieval",
      "definition": "Combining retrieval strategies such as lexical and vector search, often with metadata filters."
    },
    {
      "term": "Reranking",
      "definition": "Reordering candidate evidence using a more focused relevance evaluation, distinct from creative judgment or authorization."
    },
    {
      "term": "TF-IDF",
      "definition": "Lexical term weighting using term frequency and inverse document frequency, without automatic synonym recognition."
    },
    {
      "term": "Precision and recall",
      "definition": "Precision is relevant returned items divided by returned items; recall is relevant returned items divided by all relevant items. Empty denominators are undefined."
    },
    {
      "term": "Retrieval governance",
      "definition": "Application rules for access, project/version scope and permitted influence of retrieved evidence."
    }
  ],
  "research_references": [
    {
      "title": "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks — Lewis et al. (2020)",
      "url": "https://arxiv.org/abs/2005.11401",
      "verified": "2026-10-23",
      "note": "Combines parametric generation with a dense retrieval index; includes a fine-tuning recipe. Does not evaluate artistic collaboration."
    },
    {
      "title": "Generalization through Memorization: Nearest Neighbor Language Models — Khandelwal et al. (ICLR 2020)",
      "url": "https://arxiv.org/abs/1911.00172",
      "verified": "2026-10-23",
      "note": "Examines augmenting language-model predictions with nearest-neighbor datastore retrieval. Not a StoryTown experiment."
    },
    {
      "title": "Lost in the Middle: How Language Models Use Long Contexts — Liu et al.",
      "url": "https://arxiv.org/abs/2307.03172",
      "verified": "2026-10-23",
      "note": "Studies sensitivity to evidence position in long-context tasks. The browser lab does not simulate or reproduce this model behavior."
    }
  ],
  "software_requirements": [
    {
      "title": "scikit-learn TfidfVectorizer documentation",
      "url": "https://scikit-learn.org/stable/modules/generated/sklearn.feature_extraction.text.TfidfVectorizer.html",
      "instructions": "Local Python exercise: Python 3 plus numpy and scikit-learn. Create a virtual environment with python3 -m venv .venv; activate it (macOS/Linux: source .venv/bin/activate; Windows PowerShell: .venv\\Scripts\\Activate.ps1); then python -m pip install numpy scikit-learn. No GPU or external API needed."
    },
    {
      "title": "Supabase vector documentation — optional research",
      "url": "https://supabase.com/docs/guides/ai/vector-columns",
      "instructions": "Optional reading about pgvector in the existing infrastructure. No Supabase project, schema, subscription or storage changes are made for this lesson."
    }
  ],
  "practical_exercises": [
    {
      "id": "vectors",
      "title": "Turn the vector and change its length",
      "environment": "Browser",
      "instructions": "Use the Part 4 visual. Select the supplied static and chaotic examples, then change direction and length. Set length to zero. Record the result and explain why these coordinates do not prove semantic understanding.",
      "expected": "Supplied examples give about 0.991 and 0.220. Changing positive length at fixed direction leaves cosine unchanged. At zero length, similarity is undefined.",
      "troubleshooting": "The slider changes toy geometry only; there is no learned model. Use the visible score if the diagram is hard to see."
    },
    {
      "id": "retrieval",
      "title": "Repair the failed lexical query",
      "environment": "Browser",
      "instructions": "Use the Part 14 lab. Begin with the supplied query, then choose static/isolation vocabulary and documentary vocabulary. Toggle corpus-only versus corpus-plus-query fitting. Adjust maximum results and your relevance labels.",
      "expected": "The supplied query has no positive lexical matches. Exact overlapping words create nonzero scores. Toy precision and recall depend on your labels; they are not study results.",
      "troubleshooting": "The browser lab excludes zero-score candidates from its selected evidence, unlike the original Python printout. No synonym matching or learned reranking is implemented."
    },
    {
      "id": "vector-python",
      "title": "Run the supplied cosine example",
      "environment": "Local Python",
      "instructions": "Use the virtual environment above. Save as vectors.py and run python vectors.py. Prerequisite: numpy. Do not use a zero vector without handling the undefined denominator.",
      "expected": "Approximately 0.9909924304 and 0.2195121951.",
      "troubleshooting": "If numpy is missing, run python -m pip install numpy in the same environment. The code uses handcrafted vectors, not a trained embedding model.",
      "code": "import numpy as np\n\nrestrained_camera = np.array([0.9, 0.1])\nstatic_composition = np.array([0.8, 0.2])\nchaotic_movement = np.array([0.1, 0.9])\n\ndef cosine_similarity(a, b):\n    return np.dot(a, b) / (\n        np.linalg.norm(a) * np.linalg.norm(b)\n    )\n\nprint(cosine_similarity(\n    restrained_camera,\n    static_composition\n))\nprint(cosine_similarity(\n    restrained_camera,\n    chaotic_movement\n))"
    },
    {
      "id": "tfidf-python",
      "title": "Run the supplied TF-IDF baseline, then compare a query",
      "environment": "Local Python",
      "instructions": "Save as retrieve.py and run python retrieve.py after installing scikit-learn. First keep the supplied code unchanged. Then replace the query with static compositions isolation and rerun. As a separate experiment, fit only memories and transform the query.",
      "expected": "Unchanged code prints four 0.0 scores in memory order. With overlapping vocabulary, the static/isolation memory becomes nonzero. Record which variables you changed.",
      "troubleshooting": "Isolated and isolation do not match under the default tokenizer. No semantic inference is occurring. Record package versions with python -m pip show scikit-learn numpy for reproducibility.",
      "code": "from sklearn.feature_extraction.text import TfidfVectorizer\nfrom sklearn.metrics.pairwise import cosine_similarity\n\nmemories = [\n    \"Use static compositions to emphasize isolation.\",\n    \"Handheld movement creates documentary immediacy.\",\n    \"Avoid close-ups when the environment matters.\",\n    \"Use camera instability to express psychological collapse.\",\n]\nquery = (\n    \"How should I shoot a character \"\n    \"who feels isolated in a large room?\"\n)\nvectorizer = TfidfVectorizer()\nvectors = vectorizer.fit_transform(\n    memories + [query]\n)\nmemory_vectors = vectors[:-1]\nquery_vector = vectors[-1]\nscores = cosine_similarity(\n    query_vector,\n    memory_vectors\n)[0]\nranked = sorted(\n    zip(memories, scores),\n    key=lambda item: item[1],\n    reverse=True\n)\nfor memory, score in ranked:\n    print(round(score, 3), memory)"
    },
    {
      "id": "artistic-reflection",
      "title": "Decide what the fourth film needs",
      "environment": "Browser",
      "instructions": "Answer the final ungraded question in the notebook. Consider all three memories as candidates, preserve their reasons and project context, identify missing visual intention, and explain whether a new choice could justifiably contradict all three.",
      "expected": "A reasoned distinction between retrieving evidence and making a creative recommendation. No camera choice is scored as universally correct.",
      "troubleshooting": "Do not turn historical examples into binding rules. Your current approved intention takes precedence; ask a focused question when needed."
    }
  ],
  "comprehension_tests": [
    {
      "id": "cosine-not-probability",
      "prompt": "A cosine score is 0.99. What does it establish?",
      "options": [
        "A 99% probability that two memories have the same meaning.",
        "Strong directional similarity in this representation, not a probability."
      ],
      "answer": 1,
      "explanation": "Cosine compares vector directions. It does not establish equivalence of intention or relevance."
    },
    {
      "id": "zero-scores",
      "prompt": "The supplied TF-IDF query produces four zero scores. What should you infer?",
      "options": [
        "All four memories are equally useful.",
        "There is no shared lexical evidence under this tokenizer; printed ordering is a tie."
      ],
      "answer": 1,
      "explanation": "The default tokenizer does not equate isolated with isolation. Zero-score ties are not evidence of semantic relevance."
    },
    {
      "id": "authority",
      "prompt": "An old high-similarity memory contradicts the current approved visual bible. Does the score authorize overriding it?",
      "options": [
        "No. Authority, version and permissions require separate checks.",
        "Yes. Similarity is the final artistic authority."
      ],
      "answer": 0,
      "explanation": "Relevance scores retrieve candidates; application authority checks and filmmaker judgment remain separate."
    }
  ],
  sections: lesson22Sections
};

