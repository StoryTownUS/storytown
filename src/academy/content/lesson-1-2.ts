import type { Lesson } from "./curriculum";
export const lesson12: Lesson = {
  phase_id: 1,
  module_id: "1.2",
  title: "Tool Use, Function Calling, and Structured State",
  status: "draft",
  version: "1.0.0-imported",
  estimated_duration: 22,
  listening_duration: "18–22 minutes (source estimate)",
  source: {
    filename: "Pasted text(20261022-214113).txt",
    sha256: "df0eb8ef1f4994eb8dcf484ceea1b4f315e0110240d41e22a0c81b43973f012a",
    original_url: "/academy/lectures/1.2-original.txt",
    review_notes: [
      "Imported from the phone lecture supplied on 2026-10-22. Narrative and section order preserved. Collapsed Python code was reformatted without changing its behavior. Exported widget controls were replaced with a working local simulator; the original upload is available unchanged.",
      "Technical clarification: valid JSON establishes parseability, not schema validity. Schema validation, identifier existence, authorization, execution success, and artistic judgment are separate checks. An unknown shot ID or unsupported movement may fail application validation even when the JSON shape is valid.",
      "The Python example deliberately accepts any movement string after checking shot existence. It is a minimal teaching example, not the stricter simulator or a production authorization boundary. Browser simulation adds explicit movement validation and approval.",
      "The 18–22 minute listening duration is the supplied estimate, not a measured recording. It is distinct from the time needed for exercises.",
    ],
  },
  learning_objectives: [
    "Explain the difference between requesting an action and executing it.",
    "Trace tool schemas, arguments, application validation, execution, and returned results.",
    "Distinguish externally stored structured state from active model context.",
    "Separate validation, execution, and creative-judgment failures.",
    "Attribute gains from tool use without assuming model weights changed.",
  ],
  prerequisites: [
    "Lesson 1.1 — Anatomy of an AI Agent",
    "No installation needed to read the code or use the browser simulator",
  ],
  vocabulary: [
    {
      term: "Tool",
      definition: "A function or service exposed through a defined interface.",
    },
    {
      term: "Function calling",
      definition:
        "A model requests an operation with structured arguments; application code validates and executes it.",
    },
    {
      term: "Schema",
      definition:
        "A specification of acceptable data structure and constraints.",
    },
    {
      term: "Structured state",
      definition:
        "An application-owned record of task facts, proposals, approvals and outcomes.",
    },
    {
      term: "Active context",
      definition:
        "Information supplied to a particular model inference, including selected state and tool results.",
    },
    {
      term: "Authorization",
      definition:
        "An application-enforced check of who may perform an operation.",
    },
    {
      term: "Semantic correctness",
      definition:
        "Whether an operation makes sense for the task; valid syntax alone does not establish it.",
    },
  ],
  research_references: [
    {
      title:
        "Toolformer: Language Models Can Teach Themselves to Use Tools — Schick et al. (2023)",
      url: "https://arxiv.org/abs/2302.04761",
      verified: "2026-10-22",
      note: "The paper trains tool-use behavior. The browser simulator makes no model call and is not a reproduction of Toolformer.",
    },
  ],
  software_requirements: [],
  practical_exercises: [
    {
      id: "tool-trace",
      title: "Inspect the request, then approve the change",
      environment: "Browser",
      instructions:
        "Use the simulator in Part 5. Validate a valid shot and movement; verify that validation alone does not change the stored shot. Approve it explicitly. Repeat with an unknown shot, unsupported movement, and simulated execution failure.",
      expected:
        "Only an approved, valid request with a successful execution changes the in-memory shot. An error or pending approval never reports an applied change.",
      troubleshooting:
        "Reset returns the toy storyboard to static shots. No StoryTown project, database, model or GPU is used.",
    },
    {
      id: "read-python",
      title: "Read the Python example",
      environment: "Browser",
      instructions:
        "Read Part 9 without installing anything. Predict the success result for shot_003 and the error result for an unknown ID. Identify which line mutates state.",
      expected:
        "shot_003 becomes slow_dolly_in; an unknown ID returns Shot not found. The code does not validate movement names or authorization.",
      troubleshooting:
        "The code block is a reading exercise. It does not execute Python in your browser or on the application server.",
      code: 'shots = {\n    "shot_001": {"movement": "static"},\n    "shot_002": {"movement": "pan_left"},\n    "shot_003": {"movement": "static"}\n}\n\ndef update_shot(shot_id, movement):\n    if shot_id not in shots:\n        return {"success": False, "error": "Shot not found"}\n    shots[shot_id]["movement"] = movement\n    return {\n        "success": True,\n        "shot_id": shot_id,\n        "movement": movement\n    }\n\nresult = update_shot("shot_003", "slow_dolly_in")\nprint(result)\n',
    },
    {
      id: "approval-boundary",
      title: "StoryTown: preserve the filmmaker’s authority",
      environment: "Browser",
      instructions:
        "Answer the closing question in your notebook. Specify what the model instruction says, what application code enforces, how pending and approved changes differ, and what to log if execution fails.",
      expected:
        "A concrete protocol in which the application enforces authorization and approval independently of generated model claims.",
      troubleshooting:
        "A prompt is useful guidance but cannot be the sole enforcement boundary. Explain the roles of both instructions and code.",
    },
  ],
  comprehension_tests: [
    {
      id: "json",
      prompt:
        "A model produces valid JSON requesting a dolly-in. What does that establish?",
      options: [
        "The directing decision is artistically correct.",
        "The request is structurally valid, not necessarily artistically good.",
        "The shot has already changed.",
      ],
      answer: 1,
      explanation:
        "This is the intended answer in the supplied lecture. More precisely, parseable JSON alone does not establish schema validity; validate fields and application constraints separately. Neither form establishes artistic quality or execution.",
    },
    {
      id: "context",
      prompt:
        "StoryTown has 5,000 shots stored in its database. Does the model automatically know all of them?",
      options: [
        "Yes, because the model has access to the application.",
        "No, it must receive or retrieve the relevant information.",
        "Yes, if its context window is sufficiently large.",
      ],
      answer: 1,
      explanation:
        "Stored application state is not automatically active model context.",
    },
    {
      id: "attribution",
      prompt:
        "You add a continuity-checking tool, and the agent’s continuity improves. What is the strongest justified conclusion?",
      options: [
        "The underlying model learned spatial reasoning.",
        "The overall system improved, but the source of improvement needs to be identified.",
        "The model weights must have changed.",
      ],
      answer: 1,
      explanation:
        "Tool augmentation can improve system behavior without changing weights. Test which intervention caused the gain.",
    },
  ],
  sections: [
    {
      id: "foundations",
      title: "Foundations",
      markdown:
        "In our first lesson, we established that an AI agent is not simply a language model. It is a system that can observe an environment, make decisions, execute actions, and use the results of those actions to continue working toward a goal.\n\nToday, we're going to examine the mechanism that makes those actions possible.\n\nAnd because you've been building StoryTown, much of this will be familiar. What I want to do is connect the things you've already implemented to the formal architecture of AI agents.\n\nBy the end of this lesson, you'll understand what a tool actually is, how a language model requests its execution, how information moves between the model and the application, and why structured state is essential for reliable agents.\n\nMost importantly, we'll distinguish what the model decides from what the software does.",
    },
    {
      id: "part-1",
      title: "Part 1 — The difference between saying and doing",
      markdown:
        "Imagine you're working in StoryTown's storyboard.\n\nYou have a scene with five shots, and you tell the artificial assistant:\n\n\"Shot three isn't working. Replace the camera movement with a slow dolly-in, but preserve the character's position and the dramatic intention.\"\n\nA language model can easily respond:\n\n\"I've changed shot three to a slow dolly-in while preserving the character's position.\"\n\nBut that sentence doesn't mean anything has actually changed.\n\nThe model has generated a statement.\n\nUnless the application performs an operation on the project data, the shot remains exactly as it was.\n\nThis is the first distinction we need to establish:\n\nGenerating a description of an action is not the same as executing an action.\n\nThink of a film director giving an instruction to a camera operator.\n\nThe director says, \"Move the camera two feet closer.\"\n\nThe instruction expresses an intention. But the camera doesn't move until someone physically performs the operation.\n\nIn an AI agent, the language model may play the role of the director, while the application and its tools perform the operations.\n\nA tool is simply a function or service that the agent can request to use.\n\nIt might retrieve information, perform a calculation, generate an image, execute code, or modify a database.\n\nFor StoryTown, a tool could be `get_scene`, `get_shot_list`, `update_shot`, `generate_storyboard_image`, or `save_director_feedback`.\n\nThose names are illustrative; they aren't claims about the exact functions currently implemented in your repository.\n\nThe important idea is that each tool has a defined purpose and an interface through which it can be called.",
    },
    {
      id: "part-2",
      title: "Part 2 — How function calling actually works",
      markdown:
        'Let\'s follow a complete interaction.\n\nYou tell the assistant:\n\n"Change shot three to a slow dolly-in."\n\nThe application sends the language model two things: your request and a description of the tools available to it.\n\nOne of those tools might be described as follows:\n\n```\n{\n  "name": "update_shot",\n  "description": "Propose or apply changes to a storyboard shot",\n  "parameters": {\n    "type": "object",\n    "properties": {\n      "shot_id": {\n        "type": "string"\n      },\n      "camera_movement": {\n        "type": "string"\n      }\n    },\n    "required": [\n      "shot_id",\n      "camera_movement"\n    ]\n  }\n}\n```\n\nThis is a simplified tool schema.\n\nA schema is a formal description of the structure that some data must follow.\n\nIn this case, the tool accepts two pieces of information: a shot identifier and a camera movement.\n\nThe model receives that description and can produce a structured tool-call request.\n\nFor example:\n\n```\n{\n  "shot_id": "shot_003",\n  "camera_movement": "slow dolly-in"\n}\n```\n\nNotice what happened.\n\nInstead of writing a paragraph describing the modification, the model produced structured data that software can interpret.\n\nBut here\'s the crucial point.\n\nThe language model has still not modified the shot.\n\nIt has requested that the application execute a particular operation with particular arguments.\n\nThe application must now decide whether the request is valid.\n\nDoes shot three exist? Is the requested camera movement allowed? Does the user have permission to modify the project? Does this operation require confirmation?\n\nOnly after those checks can the application perform the update.\n\nAnd once the update is complete, the application can return the result to the model.\n\nThe model can then tell you what happened.\n\nThe model proposes a tool call; the application validates and executes it. A tool result then informs the model\'s next response.\n\nThis is the fundamental mechanism of function calling.\n\nIt is not magic, and the model doesn\'t directly reach into your application.\n\nThe model generates a structured request. The application interprets that request and decides what to do with it.',
    },
    {
      id: "part-3",
      title: "Part 3 — What does the model actually receive?",
      markdown:
        "Let's examine the information flowing through the system.\n\nWhen you send a message to an AI application, the model usually receives more than the text you typed.\n\nThe application may assemble a request containing system instructions, developer instructions, conversation history, retrieved project data, and descriptions of available tools.\n\nThe resulting request might conceptually contain:\n\n```\nSYSTEM:\nYou are a filmmaking assistant.\nPreserve the director's creative authority.\n\nPROJECT CONTEXT:\nScene: Restaurant confrontation.\nCurrent shot: Static medium close-up.\n\nUSER:\nChange shot three to a slow dolly-in.\n\nAVAILABLE TOOLS:\nget_shot(...)\nupdate_shot(...)\n```\n\nThis collection of information is part of the model's active context.\n\nIt is what the model can use during that particular inference.\n\nAnd this is where something important happens.\n\nThe model doesn't necessarily know the current state of StoryTown simply because it has access to a tool named `get_shot`.\n\nIt only knows what the application has already supplied or what it retrieves through a tool call.\n\nIf the shot changed five minutes ago and the model hasn't received the updated information, it may reason from an outdated representation.\n\nThis is why reliable agents need explicit mechanisms for observing their environments.\n\nA good agent doesn't merely assume that its previous information is still correct.\n\nIt retrieves or verifies the relevant state before making consequential changes.",
    },
    {
      id: "part-4",
      title: "Part 4 — Structured state: the agent's working record",
      markdown:
        'Now we reach a concept that becomes increasingly important as agents perform longer tasks.\n\nImagine your filmmaking assistant is responsible for reviewing an entire sequence of 25 shots.\n\nIt needs to remember which shots have been analyzed, which problems were identified, which modifications were proposed, and which modifications you\'ve approved.\n\nIf all that information exists only inside a growing conversation, several problems appear.\n\nThe conversation can become too long. Important details may be omitted when context is shortened. The model may confuse proposed changes with approved changes. And if the application restarts, the working record may disappear.\n\nOne solution is to maintain structured state outside the language model.\n\nFor example:\n\n```python\nproject_state = {\n    "scene_id": "restaurant_01",\n    "current_shot": "shot_003",\n    "reviewed_shots": [\n        "shot_001",\n        "shot_002"\n    ],\n    "pending_changes": [\n        {\n            "shot_id": "shot_003",\n            "movement": "slow dolly-in",\n            "status": "awaiting_approval"\n        }\n    ]\n}\n```\n\nThis is a Python dictionary.\n\nA dictionary stores information as key–value pairs.\n\nThe key `"scene_id"` identifies a particular piece of information. Its value, `"restaurant_01"`, identifies the scene.\n\nThe key `"reviewed_shots"` contains a list.\n\nThe key `"pending_changes"` contains a list of dictionaries, each describing a proposed modification.\n\nThe application can read and modify this state without asking the language model to reconstruct everything from memory.\n\nAnd when the model needs information from that state, the application can provide the relevant portion.\n\nThat distinction is essential:\n\nThe application\'s state and the model\'s active context are different things.\n\nThe application might store 10,000 shots in a database. The model doesn\'t need to receive all 10,000 shots every time it makes a decision.\n\nInstead, the application retrieves the shots relevant to the current task.\n\nThis reduces cost, limits unnecessary information, and makes the system more manageable.\n\nIt also allows the application to enforce rules independently of the model.\n\nFor instance, a proposed shot modification can remain marked `"awaiting_approval"` until you explicitly authorize it.\n\nThe model cannot simply declare that the change was approved.\n\nThe application controls that transition.',
    },
    {
      id: "part-5",
      title: "Part 5 — Let's inspect a tool call",
      markdown:
        "Here's a simplified interactive tool executor. Change the requested movement and observe how the application validates it.\n\nThe interactive storyboard tool simulator appears below this section on the website. It validates requests locally and does not modify StoryTown or execute a model call.\n\nThe key observation is that the same language model could produce either a valid or invalid request.\n\nThe application must be able to handle both.\n\nA reliable agent architecture assumes that model outputs can be incomplete, inconsistent, or incorrect.\n\nIt doesn't rely on the model being perfect.\n\nInstead, it builds safeguards into the execution layer.",
    },
    {
      id: "part-6",
      title: "Part 6 — Why structured outputs matter",
      markdown:
        'You might ask why we need structured tool calls at all.\n\nWhy not simply ask the model to describe the changes in natural language and let the application interpret the response?\n\nBecause natural language is flexible, and software needs predictable representations.\n\nSuppose the model writes:\n\n"Move the camera slightly closer, perhaps with a gentle push-in."\n\nThat is understandable to a human filmmaker.\n\nBut what exactly should the software store?\n\nIs the camera movement a dolly-in? A zoom? A combination? How much movement? Is it a proposal or a confirmed modification?\n\nA structured schema forces the system to represent those distinctions explicitly.\n\nFor example:\n\n```\n{\n  "shot_id": "shot_003",\n  "movement_type": "dolly",\n  "direction": "forward",\n  "intensity": "subtle",\n  "approval_status": "pending"\n}\n```\n\nNow the application has data it can validate, store, compare, and pass to another tool.\n\nThis is particularly relevant to StoryTown because you\'re coordinating multiple forms of representation.\n\nA screenplay describes dramatic events.\n\nA shot list describes cinematic decisions.\n\nA storyboard image represents a visual interpretation.\n\nA video-generation prompt translates those decisions into instructions for a generative model.\n\nEach stage requires information to move from one representation to another.\n\nIf that information is stored only as loosely formatted prose, the system becomes vulnerable to ambiguity and inconsistency.\n\nStructured data creates a more reliable bridge between stages.\n\nHowever, structured data does not automatically guarantee semantic correctness.\n\nA tool call can be perfectly valid JSON and still represent a terrible directing decision.\n\nThat distinction matters.\n\nSchema validation checks whether the request has an acceptable form. It does not establish whether the creative decision is good.\n\nThe first problem can often be solved deterministically with software.\n\nThe second requires evaluation, judgment, and potentially learning.',
    },
    {
      id: "part-7",
      title: "Part 7 — The three kinds of failure",
      markdown:
        "Let's imagine the assistant has been asked to change a shot.\n\nThere are at least three different ways the operation can fail.\n\nThe first is a structural failure.\n\nThe model provides the wrong fields, an invalid identifier, or an unsupported camera movement.\n\nThe application can detect this through validation.\n\nThe second is an execution failure.\n\nThe request is structurally valid, but the database is unavailable, the network fails, or the user lacks permission.\n\nThe application must detect the failure and report it accurately.\n\nThe third is a judgment failure.\n\nThe request is structurally valid. The tool executes successfully. The database updates correctly.\n\nBut the resulting camera movement weakens the scene.\n\nFrom the software's perspective, the operation succeeded.\n\nFrom the filmmaker's perspective, it failed.\n\nThis is a fundamental distinction in agent evaluation.\n\nAn agent can execute a task correctly while pursuing a poor decision.\n\nAnd a model can propose an excellent decision that fails because the surrounding software is unreliable.\n\nWhen we eventually evaluate An Artificial Filmmaker, we'll need to measure these dimensions separately.\n\nOtherwise, we risk attributing failures or improvements to the wrong component.",
    },
    {
      id: "part-8",
      title: "Part 8 — Tool use is not learning",
      markdown:
        "Let's return to our recurring research question.\n\nSuppose you give StoryTown a new tool that analyzes spatial continuity between shots.\n\nBefore that tool existed, the assistant frequently made continuity mistakes.\n\nAfter introducing it, continuity improves dramatically.\n\nHas the language model learned cinematography?\n\nNot necessarily.\n\nThe system has gained a new capability through its architecture.\n\nThe model can now access information or computations that were previously unavailable.\n\nThis is an example of capability augmentation through tool use.\n\nAnd it's one of the reasons modern agent systems can become substantially more capable without retraining the underlying models.\n\nA calculator is a simple example.\n\nA language model may struggle with certain arithmetic operations. Give it access to a reliable calculator, and the overall system becomes more accurate.\n\nThe model hasn't necessarily improved at arithmetic internally.\n\nIt has learned, or been instructed, how to delegate the operation to an external tool.\n\nThe same principle applies to filmmaking.\n\nA model might struggle to maintain spatial consistency across a complex sequence.\n\nBut if StoryTown provides structured spatial information and a continuity-checking tool, the system may produce much more coherent results.\n\nAgain, the critical question is where the improvement originated.\n\nWas it the model's reasoning?\n\nWas it the new tool?\n\nWas it better structured data?\n\nWas it the orchestration logic?\n\nOr was it an interaction between these components?\n\nThese are exactly the kinds of distinctions we'll eventually test experimentally.",
    },
    {
      id: "part-9",
      title: "Part 9 — Your first small Python exercise",
      markdown:
        'You don\'t need to install anything yet. I want you to read this code and understand what it does.\n\n```python\nshots = {\n    "shot_001": {"movement": "static"},\n    "shot_002": {"movement": "pan_left"},\n    "shot_003": {"movement": "static"}\n}\n\ndef update_shot(shot_id, movement):\n    if shot_id not in shots:\n        return {"success": False, "error": "Shot not found"}\n    shots[shot_id]["movement"] = movement\n    return {\n        "success": True,\n        "shot_id": shot_id,\n        "movement": movement\n    }\n\nresult = update_shot("shot_003", "slow_dolly_in")\nprint(result)\n```\n\nLet\'s walk through it.\n\nThe first section creates a dictionary named `shots`. It contains three shots, each with a camera movement.\n\nThe next section defines a function named `update_shot`.\n\nA function is a reusable piece of code that performs an operation.\n\nThis function accepts two arguments: the identifier of the shot to modify and the new camera movement.\n\nIt checks whether the shot exists.\n\nIf it doesn\'t, the function returns an error.\n\nIf it does, the function modifies the corresponding value in the dictionary and returns a success result.\n\nFinally, the code calls the function and prints the result.\n\nThe output would be:\n\n```\n{    \'success\': True,    \'shot_id\': \'shot_003\',    \'movement\': \'slow_dolly_in\'}\n```\n\nNotice that there\'s no artificial intelligence anywhere in this code.\n\nIt\'s ordinary deterministic software.\n\nGiven the same initial state and the same arguments, it performs the same operation.\n\nAn AI agent becomes interesting when a model is responsible for deciding when to call this function and what arguments to provide.\n\nBut the function itself doesn\'t need to be intelligent.\n\nThat\'s a major architectural principle.\n\nYou don\'t want the model improvising everything.\n\nYou want the model handling the decisions that benefit from flexible reasoning, while ordinary software handles operations that should be predictable and reliable.\n\nFor a production application, we\'d also need stricter validation, authorization, persistence, and error handling. This example intentionally leaves those out so we can focus on the basic mechanism.',
    },
    {
      id: "part-10",
      title: "Part 10 — Research reading",
      markdown:
        "The paper for this lesson is Toolformer: Language Models Can Teach Themselves to Use Tools.\n\n[Read Toolformer on arXiv](https://arxiv.org/abs/2302.04761).\n\nToolformer explores how a language model can be trained to decide when to call external tools, what arguments to provide, and how to incorporate the results.\n\nIt's useful because it connects tool use with model training.\n\nIn our simplified StoryTown example, the model receives a tool schema and produces a tool call.\n\nToolformer investigates how tool-use behavior can itself be developed through a training procedure.\n\nThat gives us an important distinction.\n\nA model may use tools because it was pretrained or post-trained to do so, because the current prompt describes the tools, or because a surrounding agent framework explicitly routes actions.\n\nThose are different mechanisms, even if they produce similar observable behavior.",
    },
    {
      id: "part-11",
      title: "Part 11 — Comprehension checkpoint",
      markdown:
        "1\\. A model produces valid JSON requesting a dolly-in. What does that establish?\n\nThe directing decision is artistically correct.\n\nThe request is structurally valid, not necessarily artistically good.\n\nThe shot has already changed.\n\n2\\. StoryTown has 5,000 shots stored in its database. Does the model automatically know all of them?\n\nYes, because the model has access to the application.\n\nNo, it must receive or retrieve the relevant information.\n\nYes, if its context window is sufficiently large.\n\n3\\. You add a continuity-checking tool, and the agent's continuity improves. What is the strongest justified conclusion?\n\nThe underlying model learned spatial reasoning.\n\nThe overall system improved, but the source of improvement needs to be identified.\n\nThe model weights must have changed.",
    },
    {
      id: "essential-idea",
      title: "The essential idea",
      markdown:
        "A language model generates a structured request. The application validates that request, executes the corresponding tool, and returns the result.\n\nStructured state allows the application to maintain reliable information independently of the model's active context.\n\nAnd improvements from tool use should not automatically be interpreted as improvements in the model's internal capabilities.\n\nBefore Lesson 1.3, here's a question I'd like you to think through:\n\nSuppose an agent can modify StoryTown's storyboard, but you want it to remain the filmmaker's collaborator rather than become the filmmaker. Where would you enforce the rule that it must request your approval before making a creative change: inside the model's instructions, inside the application code, or both? And why?",
    },
  ],
};
