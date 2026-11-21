import type { Lesson } from "./curriculum";
export const directingCode = `# Deterministic teaching scaffold: no LLM, training, or API calls.
import json

def run(intent="conceal", budget=4):
    state = {"intent": intent, "checked": False, "shot": None}
    trace = []
    for step in range(budget):
        observation = dict(state)
        # Handwritten policy stands in for a model-based decision.
        if not state["checked"]:
            action = "inspect_scene"
            result = {"checked": True, "fact": "Mara hides a letter"}
        else:
            action = "recommend_shot"
            result = {"shot": "wide" if intent == "conceal" else "close-up"}
        state.update(result)
        trace.append({"step": step, "observation": observation,
                      "action": action, "result": result})
        if state["shot"] is not None:
            return {"status": "finished", "state": state, "trace": trace}
    return {"status": "budget_exhausted", "state": state, "trace": trace}

if __name__ == "__main__":
    a, b = run("conceal"), run("reveal")
    assert a["state"]["shot"] == "wide"
    assert b["state"]["shot"] == "close-up"
    assert run(budget=1)["status"] == "budget_exhausted"
    print(json.dumps(a, indent=2))
`;
export const lesson11: Lesson = {
  phase_id: 1,
  module_id: "1.1",
  title: "Anatomy of an AI Agent",
  status: "draft",
  version: "1.1.0-draft",
  estimated_duration: 90,
  prerequisites: [
    "No agent framework required",
    "Basic familiarity with an AI chat interface",
    "For the optional local lab: Python variables, dictionaries, functions, and loops",
  ],
  learning_objectives: [
    "Distinguish a language model from the system acting around it.",
    "Trace observation, state, policy, action, tool result, and termination.",
    "Separate model decisions from application code and filmmaker judgment.",
    "Explain why a successful loop does not establish that model parameters learned anything.",
    "Build and instrument a bounded directing loop, then test where its behavior comes from.",
  ],
  vocabulary: [
    {
      term: "Agent",
      definition:
        "A system that selects actions from observations in an environment toward an objective. An LLM-based agent is one implementation, not the definition of all agents.",
    },
    {
      term: "Environment",
      definition:
        "The part of the world the system can observe and affect: files, tools, scene records, or a simulated set.",
    },
    {
      term: "Observation",
      definition:
        "Information available at one decision point; it may be incomplete or stale.",
    },
    {
      term: "State",
      definition:
        "The system’s current representation of task facts and progress. Application state is not identical to the world itself.",
    },
    {
      term: "Policy",
      definition:
        "A rule or distribution mapping observations/state to actions. It can be handwritten or learned.",
    },
    {
      term: "Tool",
      definition:
        "A callable interface whose implementation executes an allowed operation. A proposed call is not an executed operation.",
    },
    {
      term: "Termination",
      definition:
        "An explicit stop condition such as accepted output, error, cancellation, or exhausted budget.",
    },
    {
      term: "Trajectory",
      definition:
        "An ordered record of observations, selected actions, and returned results.",
    },
    {
      term: "Model weights",
      definition:
        "Numerical parameters learned through training; ordinary inference reads them without updating them.",
    },
  ],
  research_references: [
    {
      title:
        "ReAct: Synergizing Reasoning and Acting in Language Models — Yao et al., ICLR 2023",
      url: "https://arxiv.org/abs/2210.03629",
      verified: "2026-10-22",
      note: "Read the abstract, introduction, and the interaction examples. Identify an action and the observation it returns. The paper studies interleaved reasoning and action; this lesson’s deterministic simulation is not a reproduction of its results.",
    },
  ],
  software_requirements: [
    {
      title: "Python downloads",
      url: "https://www.python.org/downloads/",
      instructions:
        "Local lab only: install a supported Python 3 release. Verify with python3 --version (macOS/Linux) or py --version (Windows). No third-party packages or GPU needed.",
    },
    {
      title: "Python virtual environments",
      url: "https://docs.python.org/3/tutorial/venv.html",
      instructions:
        "Optional isolation: python3 -m venv .venv; run .venv/bin/python directing_agent.py. Windows: py -m venv .venv, then .venv\\Scripts\\python.exe directing_agent.py. This lab uses only the standard library.",
    },
  ],
  practical_exercises: [
    {
      id: "loop",
      title: "Trace a directing decision",
      environment: "Browser",
      instructions:
        "Before stepping, predict the recommendation for “conceal.” Step through the loop and identify when the environment changes. Reset and choose “reveal.” Then simulate a failed tool and run with a one-action budget. Record which mechanism changed the result.",
      expected:
        "Conceal → wide; reveal → close-up. Tool failure stops with an error. A budget of one stops after inspection, before a shot is recommended. These choices are teaching rules, not universal cinematography judgments.",
      troubleshooting:
        "Reset starts a fresh trajectory. Direction and budget are locked during a run to keep the trace consistent. No internet, model, or GPU is involved.",
    },
    {
      id: "python",
      title: "Build the minimal directing loop",
      environment: "Local Python",
      instructions:
        "Save the code as directing_agent.py and run python3 directing_agent.py (Windows: py directing_agent.py). Read the trace before modifying it. Add an explicit error result for a missing scene; do not retry forever.",
      expected:
        "A JSON record with status finished and shot wide. Three assertions pass silently: conceal, reveal, and budget exhaustion. Explain why these assertions test orchestration rather than model intelligence.",
      troubleshooting:
        "If the command is missing, use the Python install link and reopen your terminal. An AssertionError means behavior changed: inspect your trace before changing the expected result. Keep indentation consistent.",
      code: directingCode,
    },
    {
      id: "storytown",
      title: "Design a StoryTown attribution experiment",
      environment: "Browser",
      instructions:
        "Use the notebook below. Write a short scene and one directing intention. Sketch screenplay interpretation → observation → proposed shot → validation → recommendation. Name who owns each step: model, code, or filmmaker. Compare a fixed policy against an intention-aware policy on the same scene, then specify an unseen scene for transfer testing. Record both successes and failures.",
      expected:
        "A protocol with a fixed input set, explicit success criterion, logged trajectories, and a held-out scene. State whether the intervention changes prompt, context, retrieval, memory, orchestration, or weights.",
      troubleshooting:
        "A better result on the same scene does not demonstrate transfer. Do not score your preferred framing as universally correct; define the narrative intention and obtain independent judgment where possible.",
    },
  ],
  comprehension_tests: [
    {
      id: "execution",
      prompt:
        "The model emits a tool-call JSON object. What makes the action happen?",
      options: [
        "The JSON automatically changes the environment",
        "Application code validates and dispatches the call, then records its result",
        "The model weights update",
      ],
      answer: 1,
      explanation:
        "The host executes the allowed operation. A suggested call and its actual effect are different events.",
    },
    {
      id: "learning",
      prompt:
        "The agent improves after the filmmaker adds a clearer intention to the prompt. What is established?",
      options: [
        "Continual learning in the model weights",
        "Transfer to all new scripts",
        "Improved behavior under a changed input; weight learning has not been shown",
      ],
      answer: 2,
      explanation:
        "Input conditioning can improve behavior without a parameter update. Learning may also occur through external mechanisms; specify what changed, where it is represented, and whether it generalizes. This example alone does not establish weight learning.",
    },
    {
      id: "stop",
      prompt:
        "A tool never returns a useful shot. What should the harness enforce?",
      options: [
        "A bounded budget and explicit error/stop status",
        "Unlimited retry until it sounds confident",
        "A fabricated tool result",
      ],
      answer: 0,
      explanation:
        "Reliability includes stopping honestly. A missing result must not become a claimed success.",
    },
    {
      id: "persistence",
      prompt:
        "A preference is saved in an external file but not loaded for the next run. What follows?",
      options: [
        "It necessarily affects the next decision",
        "Storage alone does not make it available to the policy",
        "It is now a model parameter",
      ],
      answer: 1,
      explanation:
        "Persistent storage and retrieval into a decision context are separate mechanisms.",
    },
  ],
  sections: [
    {
      id: "opening",
      title: "A collaborator is a system",
      markdown: `Imagine a scene in which Mara slips a letter under a plate while her brother enters the kitchen. You ask an AI for a shot that keeps the letter’s meaning hidden. It proposes a wide frame. That single response may be useful, but usefulness alone does not tell us whether we have an agent or whether anything learned.

A language model takes a represented input and produces output, typically by predicting tokens conditioned on context. An agent adds a relationship to an environment: it observes, selects an action, receives the consequence, and can decide what to do next. The model may participate in that decision, while ordinary application code owns tool execution, state updates, and stop conditions. Some agents use no language model at all.

Think of the distinction between an actor and a film production. The actor contributes interpretation; the production supplies the script, access to the set, scheduling, continuity records, and constraints. An intelligent performance does not contain all the machinery that made the scene possible. Likewise, calling the whole application “the model” hides the places where capability actually comes from.`,
    },
    {
      id: "anatomy",
      title: "Follow the observation–action loop",
      markdown: `Start with an objective: recommend a shot that conceals the letter’s significance. The environment holds a scene record. An observation exposes part of that record. Application state tracks whether the scene has been inspected, what constraints have been supplied, and which recommendation exists. These are representations, not the physical set itself.

The policy chooses an action from what is available. In a model-based system, a prompt can ask a model to propose a structured tool call. The host must validate the name, arguments, permissions, and budget before dispatch. The tool returns a result or an error. Only that returned evidence should update the state. A policy that simply claims “I checked continuity” has not checked anything.

A useful minimal loop is observe → select → validate and act → record result → evaluate stop. Stop can mean success, a tool error, cancellation, or budget exhaustion. The system should distinguish these outcomes instead of returning a confident sentence for all of them. A travel assistant checking opening hours follows the same pattern: selecting a search action is different from receiving current hours and deciding whether another search is needed.

The simulator below exposes each boundary. It uses a handwritten policy, not an LLM. Its wide/close-up mapping is deliberately simple so you can inspect the mechanism. It teaches control flow; it does not train a filmmaker or simulate a model’s internal reasoning.`,
    },
    {
      id: "computational",
      title: "Where does everything live?",
      markdown: `The scene and current trace live in application memory during a run. In a real model call, selected parts are serialized into the model’s active context. That context is temporary input. It is not the same as a database and does not automatically survive a fresh session. The model weights live in the inference runtime; standard generation reads them without applying an optimizer update.

An episodic memory stores particular events, such as a director rejecting a close-up on Tuesday. A retrieval index helps locate stored items; the index is not the episode itself. Semantic or conceptual memory stores a more general proposition, such as a stated preference for withholding emotional information. A reflection is a generated interpretation of experience and may be wrong. A learned policy is a behavior-selection rule acquired through a learning procedure; it can live in model parameters or in a separate learned controller. None of these should be collapsed into “memory.”

In this demo, the policy is fixed code, the trace is temporary React state, and your course notes are external browser storage. Notes are not supplied to the simulated policy. The demo stores no learned policy, retrieves no memories, and updates no model weights. Resetting clears the run, while your saved notebook remains. That separation is part of the lesson.`,
    },
    {
      id: "attribution",
      title: "Where did the capability come from?",
      markdown: `Suppose a second attempt is better. Ask what changed before deciding why. Prompting changes the instruction. Active context changes what is immediately visible. Retrieval selects information from outside the current context. External memory preserves information across runs, but only helps a decision if some mechanism uses it. Abstraction proposes a general rule from examples. Orchestration changes how components are connected; planning changes the candidate actions or their order. Fine-tuning changes learned parameters, including adapter parameters when using LoRA. These interventions can coexist, so change one at a time where possible.

Remembering retains information; retrieval accesses it. Recombination assembles known pieces in a new arrangement. Abstraction extracts a general relation. Revision changes a prior belief or rule in response to evidence. Transfer applies acquired behavior to a different task or situation. Representational expansion would require evidence that the system can express or distinguish something it could not adequately represent before. A fluent explanation or a good result on one repeated scene establishes none of these stronger claims by itself.

For StoryTown, make the research question concrete: can an artificial collaborator become better at working with a filmmaker through the experience of being directed? Log the original intention, proposed shot, human correction, mechanism used to preserve that correction, and performance on unseen scenes. A correction left in the current prompt tests context conditioning. A correction retrieved into a fresh run tests an external-memory pathway. Evidence of parameter learning requires an actual parameter-update procedure and an appropriate comparison.`,
    },
    {
      id: "research",
      title: "Read ReAct as a system designer",
      markdown: `ReAct, by Yao and colleagues, investigates interleaving language-based reasoning with actions and returned observations. Open the paper in the resources section. Read one interaction example and annotate which parts are model-generated text, which are actions, and which are environment observations. Then identify what the surrounding application must implement for that interaction to work.

Do not treat a generated reasoning trace as privileged access to the model’s true internal cause. For this module, a trace is an observable record useful for debugging actions and outcomes. The deterministic loop here is inspired by that interaction pattern, not a reproduction of the paper’s experiments. We make no benchmark claim from this simulation.

The practical next step is to write a bounded loop yourself before adding a framework. If you cannot point to the observation, state, action dispatcher, returned result, and stop condition in your own code, a framework can make the system harder to inspect. Module 1.2 develops structured state and tool contracts in the imported phone lecture, available as a draft for review.`,
    },
    {
      id: "test",
      title: "Test the system you actually built",
      markdown: `Predict the demo’s behavior before you run it. Compare conceal and reveal while holding the scene fixed. This intervention changes an input to a handwritten policy. Next, exhaust the budget and trigger an inspection failure. Both should end without claiming a completed recommendation. These are tests of operational behavior, not evidence of learned cinematic judgment.

For the Python lab, capture the full trajectory and test the same boundaries. If you later replace the policy with a real model, keep the dispatcher and validation boundary explicit. Separate model output from tool execution in the logs. Fix or record model version, sampling settings, scene inputs, and budget. Compare against the deterministic baseline using a rubric tied to the filmmaker’s intention.

You have understood this module when you can explain what enters the system, what comes out, which state changed, what survived the run, whether any weights changed, and what an unseen-scene experiment would need to establish. Your first research habit is to locate the mechanism before naming the improvement.`,
    },
    {
    "id": "phone-discussion",
    "title": "From the phone lecture: preference, judgment, and revision",
    "markdown": "Source note: The following closing discussion was supplied by Alejandro from the teaching chat on 2026-10-22. It is reproduced as supplied. The preceding lesson remains a website draft pending the complete original lecture.\n\nExactly. And you've identified something important that goes beyond simply distinguishing memory from learning.\n\nYou're distinguishing remembering a preference from developing judgment about when that preference should apply.\n\nImagine you've repeatedly told StoryTown that you dislike handheld camera movement. The simplest system stores that preference and avoids handheld shots. That's personalization through memory.\n\nBut suppose you're directing a scene in which a character experiences sudden panic. Handheld movement might be precisely the right cinematic choice.\n\nA more sophisticated collaborator could recognize that your preference isn't necessarily an absolute prohibition. It could understand why you generally dislike handheld movement, identify the dramatic circumstances in which it might be effective, and propose an exception.\n\nAnd here's where your research question becomes interesting.\n\nIf the agent makes that distinction, where did the judgment come from?\n\nPerhaps its pretrained model already understands the dramatic function of handheld cinematography. Perhaps the prompt explicitly instructs it to treat preferences as contextual. Or perhaps, through repeated interactions with you, the system has developed a more useful generalization about your directing philosophy.\n\nWe would need experiments to distinguish those possibilities.\n\nThere's also one scientific nuance I want to introduce.\n\nIn machine learning, learning is broader than changing model weights. A system can learn an effective policy or acquire useful information through external mechanisms. So we shouldn't say that storing a preference can never constitute learning.\n\nInstead, we should be precise about what was learned, where it was represented, and whether it generalizes.\n\nYour answer suggests a particularly useful hierarchy:\n\n1. Preference retention: The system remembers that you dislike handheld shots.\n2. Contextual interpretation: It understands that your preference may depend on dramatic circumstances.\n3. Generalization: It applies that understanding appropriately to situations it hasn't encountered.\n4. Revision: It changes its interpretation when your subsequent decisions provide contradictory evidence.\n\nThe fourth is particularly important to An Artificial Filmmaker, because a collaborator shouldn't simply accumulate rules. It should be capable of discovering when its rules are inadequate.\n\nAnd that gives us a much sharper experimental question:\n\nCan an artificial filmmaker learn not just what a director prefers, but the underlying reasons for those preferences—and recognize when those reasons no longer apply?\n\nThat is a testable research hypothesis, provided we design the right controls.\n\nYou've demonstrated the conceptual distinction I wanted from Lesson 1.1.\n\nNow we're ready for Lesson 1.2: Tool Use, Function Calling, and Structured State, where we'll open up the software architecture and examine exactly how an agent turns a decision into an executable action."
},
  ],
};
