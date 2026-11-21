import type { Lesson } from "./curriculum";
import { lesson41Sections } from "./lesson-4-1-sections";
export const lesson41: Lesson = {
  "phase_id": 4,
  "module_id": "4.1",
  "title": "Neural Networks, Tensors, and Transformers",
  "status": "draft",
  "version": "1.0.0-imported",
  "estimated_duration": 70,
  "listening_duration": "35–40 minutes (supplied estimate; not a measured recording)",
  "source": {
    "filename": "Lesson 4.1 — complete message supplied 2026-11-03",
    "sha256": "3eddc6cfc539c15dd7e0461d642eeab7d206ff2fd001b7bd666afd875b67708e",
    "original_url": "/academy/lectures/4.1-supplied.txt",
    "review_notes": [
      "Complete introduction, Parts 1–33 and closing are imported in order, superseding the earlier preview. The normalized archive removes invisible citation artifacts. It preserves missing symbols as supplied; the reading version marks notation repairs and uses readable equations for narration.",
      "Canonical position is Phase 4 lesson 1 / lesson 13 of 32 overall. The supplied Lesson 1 of 32 header remains archived. Lesson 4.2 is still planned, with no invented lecture substituted.",
      "Parts 5, 8, 9, 10 and 20 restore missing variable labels. Part 20 also restores the missing equality in scaled dot-product attention. Matrix rows and the chain rule are transcribed to readable notation. The supplied Python is unchanged apart from a code fence.",
      "With biases, composing affine layers without nonlinearities gives an affine map; Part 6 uses linear informally. ReLU is nonlinear even though each positive/negative branch is linear. Sigmoid’s output range alone does not guarantee calibrated probabilities.",
      "The neuron calculator manually changes parameters; it does not learn. The training lab really updates one scalar weight using an analytic derivative and SGD, with no automatic differentiation or deep backpropagation. The 1,000-epoch run matches the supplied four-example Python; no hosted model weights or project state are modified.",
      "The attention lab computes one query row using hand-assigned keys/values, d-k = 2, stable softmax and an optional pre-softmax causal mask. Changing position changes the mask; query values stay manually controlled. It has no learned projections, token embeddings, multi-head training or semantic relevance claims. Attention weights are not evidence of faithful causal explanations.",
      "Array shape is the practical tensor convention used here, not a full mathematical definition. Image/video layouts vary. The original 2017 transformer is an encoder-decoder model; modern decoder-only language models differ. The overview is not a universal claim about every foundation model.",
      "The 86-billion-neuron figure is an approximate population estimate, not an exact count in every person. Azevedo et al. studied adult male brains. Positive/negative artificial weights are mathematical signs, not biological synaptic equivalence or electrical charges transferred between simulated neurons.",
      "The 1986 backpropagation paper’s importance is preserved without claiming sole invention. Its DOI resolver could not be fetched directly; title, authors and 1986 issue were verified in the primary Nature search result. Other resource pages were checked directly. Leibniz, emergence and the Chinese Room are bounded philosophical connections, not proofs of consciousness or understanding.",
      "The original Part 33 question is preserved. Fixed model weights imply no new parameter learning in these sessions; system-level learning requires durable improvement attributable to experience, with baselines and held-out evaluation. Updating weights requires a training procedure on appropriate examples/objectives, not merely adding a specialist or more context."
    ]
  },
  "learning_objectives": [
    "Calculate weighted sums, bias and activation while distinguishing numerical signs from biological signals.",
    "Explain loss, gradient, backpropagation and optimizer updates as separate operations.",
    "Read tensor shapes and matrix dimensions for a simple feed-forward layer.",
    "Compute a scaled dot-product attention row and explain causal masking.",
    "Distinguish in-context adaptation, external-memory adaptation and parameter learning in StoryTown."
  ],
  "prerequisites": [
    "Lesson 3.4 — Generalization, Transfer, and Representation",
    "Basic arithmetic; no calculus installation or GPU required"
  ],
  "vocabulary": [
    {
      "term": "Weight",
      "definition": "A learned or manually specified numerical parameter multiplying an input or representation."
    },
    {
      "term": "Bias",
      "definition": "An additive parameter shifting a pre-activation value."
    },
    {
      "term": "Activation",
      "definition": "A transformation, often nonlinear, applied within a network."
    },
    {
      "term": "Loss",
      "definition": "A specified numerical training objective measuring prediction error or another target."
    },
    {
      "term": "Gradient",
      "definition": "Local derivatives describing how the objective changes with its arguments."
    },
    {
      "term": "Backpropagation",
      "definition": "Efficient chain-rule calculation of gradients through a computation graph."
    },
    {
      "term": "Optimizer",
      "definition": "An update procedure using gradients and possibly additional state to change parameters."
    },
    {
      "term": "Tensor shape",
      "definition": "The sizes of the axes of a numerical array in this practical deep-learning convention."
    },
    {
      "term": "Attention",
      "definition": "A learned information-combination operation using normalized query/key scores and value vectors."
    },
    {
      "term": "Causal mask",
      "definition": "A restriction preventing a position from attending to later positions in an autoregressive sequence."
    },
    {
      "term": "Inference",
      "definition": "Computing outputs with current parameters; ordinary inference does not automatically update them."
    },
    {
      "term": "System-level learning",
      "definition": "Durable behavioral improvement attributable to experience under an explicit operational definition."
    }
  ],
  "research_references": [
    {
      "title": "A Logical Calculus of the Ideas Immanent in Nervous Activity — McCulloch and Pitts (1943)",
      "url": "https://doi.org/10.1007/BF02478259",
      "note": "Primary publisher abstract and bibliographic record for the early logical neural model.",
      "verified": "2026-11-03"
    },
    {
      "title": "Learning Representations by Back-Propagating Errors — Rumelhart, Hinton and Williams (1986)",
      "url": "https://doi.org/10.1038/323533a0",
      "note": "Nature bibliographic details and abstract verified via primary search result; DOI direct fetch was blocked by the publisher authentication redirect. Earlier differentiation history is acknowledged in the lecture.",
      "verified": "2026-11-03"
    },
    {
      "title": "Attention Is All You Need — Vaswani et al. (2017)",
      "url": "https://arxiv.org/abs/1706.03762",
      "note": "Original sequence-to-sequence transformer; the browser lab illustrates one arithmetic row, not the paper’s training results.",
      "verified": "2026-11-03"
    },
    {
      "title": "Deep Learning — Goodfellow, Bengio and Courville (2016)",
      "url": "https://www.deeplearningbook.org/",
      "note": "Free author textbook with linear algebra, feed-forward networks, optimization and representation learning.",
      "verified": "2026-11-03"
    },
    {
      "title": "Minds, Brains, and Programs — Searle (1980)",
      "url": "https://doi.org/10.1017/S0140525X00005756",
      "note": "Primary Cambridge record for the Chinese Room argument. Philosophical positions remain contested.",
      "verified": "2026-11-03"
    },
    {
      "title": "Equal Numbers of Neuronal and Nonneuronal Cells — Azevedo et al. (2009)",
      "url": "https://pubmed.ncbi.nlm.nih.gov/19226510/",
      "note": "Primary study abstract contextualizes the approximate 86-billion estimate from adult male brains; not a count of each learner’s brain.",
      "verified": "2026-11-03"
    }
  ],
  "software_requirements": [
    {
      "title": "Python tutorial",
      "url": "https://docs.python.org/3/tutorial/",
      "instructions": "Optional Python 3 only; no packages, API key or GPU. Check python3 --version (Windows: py --version), save the complete example as lesson_4_1.py, then run python3 lesson_4_1.py (Windows: py lesson_4_1.py). Browser laboratories require no installation."
    }
  ],
  "practical_exercises": [
    {
      "id": "manual-neuron",
      "title": "Inspect a weighted sum",
      "environment": "Browser",
      "instructions": "In Part 5, edit inputs, weights and bias. Make the sum negative and switch between linear, ReLU and sigmoid.",
      "expected": "Linear keeps the signed sum, ReLU clamps it at zero, and sigmoid transforms it to a value between zero and one.",
      "troubleshooting": "Manually changing weights is not algorithmic learning. These inputs are nonnegative; negative input times negative weight contributes positively in general."
    },
    {
      "id": "train-one",
      "title": "Apply a real scalar update",
      "environment": "Browser",
      "instructions": "Reset Part 10’s training lab and apply one update at rate 0.1. Then reset and try rate 0.5.",
      "expected": "Default: gradient −12, weight 1.7, loss 9 → 0.36. Rate 0.5 overshoots and increases loss.",
      "troubleshooting": "One training example does not establish broad generalization. The analytic derivative is not a deep-network backpropagation implementation."
    },
    {
      "id": "masked-attention",
      "title": "Discover what the mask changes",
      "environment": "Browser",
      "instructions": "In Part 20, use query [1, 0], position B, causal masking on; then disable the mask. Finally select A with masking on.",
      "expected": "B masks C, giving its weight zero. Unmasking allows C. At A with causal masking, A receives weight 1 and output [1, 0].",
      "troubleshooting": "These hand-assigned vectors do not encode film meanings or learned relevance. Weights sum to one over allowed positions, not over possible answers."
    },
    {
      "id": "python-training",
      "title": "Run the full supplied one-weight program",
      "environment": "Local Python",
      "instructions": "Run the Part 27 Python or the separate 1,000-epoch browser button.",
      "expected": "Learned weight approximately 2 and prediction for 5 approximately 10 (minor floating-point differences expected).",
      "troubleshooting": "Four examples per epoch mean 4,000 weight updates; no hidden layer, bias, torch installation or GPU is involved.",
      "code": "training_data = [\n    (1.0, 2.0),\n    (2.0, 4.0),\n    (3.0, 6.0),\n    (4.0, 8.0)\n]\nweight = 0.5\nlearning_rate = 0.01\nfor epoch in range(1000):\n    total_loss = 0.0\n    for x, target in training_data:\n        prediction = weight * x\n        error = prediction - target\n        loss = error ** 2\n        gradient = 2 * error * x\n        weight -= learning_rate * gradient\n        total_loss += loss\nprint(\"Learned weight:\", weight)\nprint(\"Prediction for 5:\", weight * 5)"
    },
    {
      "id": "memory-v-weights",
      "title": "Answer the original Part 33 exercise",
      "environment": "Browser",
      "instructions": "In your notebook, distinguish fixed foundation-model weights from durable changes in retrieved memories. State what training intervention would change parameters and how to evaluate it.",
      "expected": "No new parameter learning under the fixed-weight condition. System-level learning is plausible only if durable improvement is causally supported. Parameter acquisition needs a training objective, examples and an update process, followed by retention and held-out tests.",
      "troubleshooting": "A convincing single response or the existence of memories does not prove improvement or generalization."
    }
  ],
  "comprehension_tests": [
    {
      "id": "backprop",
      "prompt": "Which operation updates parameters?",
      "options": [
        "Backpropagation alone always updates them.",
        "The optimizer uses gradients; backpropagation calculates them."
      ],
      "answer": 1,
      "explanation": "Gradient computation and parameter updates are distinct. The small lab uses an analytic derivative rather than a deep computation graph."
    },
    {
      "id": "mask",
      "prompt": "At query position B with causal masking, can position C contribute?",
      "options": [
        "No, it is masked before normalization.",
        "Yes, if its raw score is high enough."
      ],
      "answer": 0,
      "explanation": "A masked future position has zero attention weight irrespective of its finite unmasked score."
    },
    {
      "id": "learning",
      "prompt": "Weights are unchanged but retrieved directing history improves future behavior. What changed?",
      "options": [
        "The model necessarily trained itself.",
        "External information available to the system changed; parameter learning has not occurred."
      ],
      "answer": 1,
      "explanation": "System-level learning is an operational claim requiring durable improvement attributable to experience. Context use is not evidence that foundation-model weights changed."
    }
  ],
  sections: lesson41Sections
};
