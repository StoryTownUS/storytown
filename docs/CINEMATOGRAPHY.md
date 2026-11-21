# Story Town — Cinematography & Shot Grammar

> **Canonical reference document for AI agents and engine logic.**
> This document consolidates `cinematic-grammar`, `cinematography-framework`, and `shot-grammar-engine`.
> **Purpose:** Guide AI agents and the deterministic engine in transforming screenplay scenes into coherent cinematic shot sequences and specific frame compositions.

---

# I. THE CORE PRINCIPLE

Cinema communicates through visual sequencing. Shots are not random images. They follow rules that help the audience:
- understand space
- follow action
- feel emotional shifts
- maintain continuity

The agent's task is to produce **edit-ready coverage**, not decorative images.

**The pipeline is:**
`screenplay` → `beats` → `cinematic coverage` → `shots`

Every frame must answer this question:
> **What emotional state should the audience feel in this moment?**

Composition is emotional architecture. Before dialogue or acting, the frame already tells the audience who has power, who is trapped, and where tension lies.

---

# II. SHOT SEQUENCING GRAMMAR

Every scene should follow a structural progression.
```
Scene
 ├── Orientation      (where are we?)
 ├── Primary Action   (what happens?)
 ├── Reaction         (how do characters respond?)
 ├── Detail / Insert  (what matters narratively?)
 └── Transition       (how do we exit?)
```

## Dialogue Coverage
Dialogue scenes require **coverage pairs** — this ensures editors can cut between speakers naturally.
1. **Establishing / wide** (Orient the audience)
2. **Medium shot speaker A** (Primary dialogue)
3. **Reaction shot B** (Emotional response)
4. **Reverse medium B** (B's dialogue)
5. **Reaction A** (A's response)

## Action Coverage Grammar
Action scenes prioritize **movement clarity**.
1. **Wide orientation** (Establish action space)
2. **Tracking / movement** (Follow the action)
3. **Close detail** (Impact moment)
4. **Reaction** (Character response)
5. **Wide re-orientation** (Re-establish geography)

## Strategic Shot Rules
- **Emotional Emphasis:** When a scene reaches an emotional beat → use a close shot.
- **Insert Shot:** When an object is narratively important (gun, phone notification) → insert shot.
- **Reaction Rule:** Important moments should show character response (conveys emotional meaning better than dialogue).
- **Scene Exit:** Scenes should end with a visual beat (wide shot, cutaway) to give the editor a clean transition.

---

# III. COMPOSITION DECISION FRAMEWORK

Once the emotional state (Stability, Tension, Isolation, Intimacy, Dominance, Vulnerability, etc.) is identified, choose the visual strategy.

## 1. Balance vs. Imbalance
- **Balanced**: Even distribution. Creates stable, calm, classical feeling. Harmony, control.
- **Imbalanced**: Breaking balance makes the viewer lean in. Tension, conflict, unease.

## 2. Rule of Thirds
- Important subjects sit on intersections.
- **Breaking it**: Pushing subjects to the extreme edge creates isolation and discomfort.

## 3. Depth and Layering
- Foreground, midground, background. Creates spatial richness and realism.
- **Breaking it**: Flatten the image with flat walls for emotional isolation and claustrophobia.

## 4. Leading Lines
- Lines within the environment guide the eye.
- **Breaking it**: Lines leading away create disorientation.

## 5. Frame Within Frame
- Windows, doorways. Creates confinement, entrapment, or intimacy.
- **Breaking it**: Removing all framing elements when a character breaks free.

## 6. Negative Space
- Large empty areas surrounding the subject. Emphasizes emotional isolation, vulnerability.
- **Breaking it**: Crowding the subject produces anxiety/claustrophobia.

## 7. Symmetry & Center Framing
- **Symmetry/Center**: Authority, dominance, formal control.
- **Off-center**: Displaced, lack of control, emotional instability.

---

# IV. CINEMATOGRAPHY TOOLKIT

## Lens Choice
Lens choice affects psychological distance.
- `24mm` (wide): Environment emphasis
- `35mm`: Natural human perspective
- `50mm`: Neutral cinematic standard
- `85mm`: Emotional closeups
- `135mm+`: Compression / surveillance feeling

## Camera Movement
Movement should reflect narrative energy.
- `static`: Calm / observational
- `slow push`: Tension / realization
- `tracking`: Pursuit / momentum
- `handheld`: Instability

---

# V. THE SHOT GRAMMAR ENGINE (Architecture)

> **File:** `src/lib/shot-grammar-engine.ts`
> **Runtime:** ~0ms per scene (fully deterministic, no LLM calls)

The deterministic Shot Grammar Engine acts as the technical scaffold. It translates screenplay text into structured, mathematically precise shot coverage before the LLM even sees it.

## The Problem It Solves
LLMs are terrible at maintaining cinematic coverage logic. Left to their own devices, they will generate five identical "medium shots of them talking" or hallucinate impossible camera angles.

## The Data Transformation
**Input:** Script JSON (Scene → Action Lines → Dialogue) + Shot Context
**Engine:** Applies mathematical coverage rules depending on scene type
**Output:** `ShotRows` possessing `camera_setup`, `framing`, `subject`, `setup_type`

## The AI Separation of Concerns
1. The **Deterministic Engine** defines: *"We need a Reverse OTS Medium Shot here for continuity."*
2. The **Cinematography LLM** reads that constraint and adds: *"Low-key lighting with motivated practicals, subject is pushed to the edge of the frame to show powerlessness."*

By separating the structural math (deterministic engine) from the visual poetry (LLM), we guarantee edit-ready sequences without losing descriptive richness.
