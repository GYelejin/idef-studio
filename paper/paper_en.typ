#import "@preview/charged-ieee:0.1.4": ieee

#show: ieee.with(
  title: [Software Code Generation Using IDEF0 Functional Diagrams and Large Language Models],
  abstract: [
    Large language models (LLMs) are effective at synthesizing isolated functions, but a single prompt for a multi-module program often leads to inconsistent interfaces, altered signatures, and broken inter-module links. We present IDEF0 Studio, a visual modeling and code synthesis environment that uses IDEF0 diagrams as a formal architectural framework for step-by-step Python generation. The environment maps Input–Control–Output–Mechanism (ICOM) flows to pure-function contracts, validates diagrams with eight lint rules, and traverses the decomposition tree bottom-up. For each block, a Generator Agent works in a shared conversation. The generated code undergoes deterministic AST analysis in a Pyodide Web Worker and semantic audit by an isolated Verifier Agent with no generation history, with up to three repair iterations. Individual functions and assembled `main.py` programs can be tested in an isolated Python sandbox. Offline checks on 16 models (55 diagrams, 158 blocks, 474 ICOM ports) and 481 unit tests confirmed 100.0% assembly. In the command-line experiment (`korolev-k5`), all 16 assembled files passed the `ast.parse` syntax check. On the first attempt, 60.8% of blocks (96/158) passed the structural check and LLM audit. After the repair loop, 91.1% (144/158) passed. On the 11 fully annotated models, 99.1% of blocks (115/116) passed, with 0.41 repair iterations per block. On five software systems (73 blocks), IDEF0 achieved 93.2% completeness compared with 76.7% for monolithic Zero-Shot and 84.9% for Chain-of-Thought, and reached 100.0% on the 32-block system.
  ],
  authors: (
    (
      name: "Marina Yurievna Baryshnikova",
      department: [Department of Computer Software and Information Technologies],
      organization: [Bauman Moscow State Technical University],
      location: [Moscow, Russia],
      email: "baryshnikovam@bmstu.ru",
    ),
    (
      name: "Artem Pavlovich Kulichenkov",
      department: [Department of Computer Software and Information Technologies],
      organization: [Bauman Moscow State Technical University],
      location: [Moscow, Russia],
      email: "kulichenkovap@student.bmstu.ru",
    ),
    (
      name: "Artem Sergeevich Zinin",
      department: [Department of Computer Software and Information Technologies],
      organization: [Bauman Moscow State Technical University],
      location: [Moscow, Russia],
      email: "zininas@student.bmstu.ru",
    ),
    (
      name: "Arseniy Georgievich Batuev",
      department: [Department of Computer Software and Information Technologies],
      organization: [Bauman Moscow State Technical University],
      location: [Moscow, Russia],
      email: "batuevag@student.bmstu.ru",
    ),
    (
      name: "Nikita Mihailovich Sklyar",
      department: [Department of Computer Software and Information Technologies],
      organization: [Bauman Moscow State Technical University],
      location: [Moscow, Russia],
      email: "sklyarnm@student.bmstu.ru",
    ),
    (
      name: "Fedor Mihailovich Panov",
      department: [Department of Computer Software and Information Technologies],
      organization: [Bauman Moscow State Technical University],
      location: [Moscow, Russia],
      email: "panovfm@student.bmstu.ru",
    ),
  ),
  index-terms: ("Generative AI", "Trustworthy AI", "Functional Decomposition", "IDEF0", "Code Synthesis", "Two-Agent Verification", "Human-in-the-Loop", "Pyodide"),
  bibliography: bibliography("refs.bib"),
)

#set text(font: "Libertinus Serif", lang: "en")
#set math.equation(numbering: "(1)")
#show raw.where(block: true): set text(font: "DejaVu Sans Mono", size: 7pt)
#show table.cell: set text(size: 7pt)

= Introduction

Large language models (LLMs) have been effective at solving isolated algorithmic tasks and generating individual functions @chen2021evaluating, @austin2021program, @li2022competition. Empirical studies of developers working with AI assistants show that engineers spend a substantial share of their time reading, auditing, and correcting generated code in multi-module systems @vaithilingam2022expectation, @barke2023grounded. Reliable software requires strict modularity, explicit interfaces, and consistent composition of subroutines @parnas1972criteria.

A single monolithic prompt for a complex program increases cognitive and contextual load @sweller1988cognitive. An autoregressive model generates text linearly, token by token @vaswani2017attention, whereas software architecture is hierarchical. As the number of modules grows, the model tends to omit subfunctions, insert stubs, rename arguments, and violate call contracts @gou2024critic. Self-review is another source of error. When one model generates and critiques code in the same conversation, the preceding context can make its own errors harder to detect @madaan2023selfrefine, @olausson2024selfrepair, motivating the separation of generation from independent audit @zheng2023judging, @chen2023codet.

We use IDEF0 functional modeling @ross1977structured, @nist1993idef0, @ieee1998idef0 as a formal intermediary between the engineer and the LLM. IDEF0 Studio is a cross-platform application built with React, TypeScript, and Tauri. It combines a visual diagram editor with Ramus `.rsf` import, an eight-rule linter, a two-agent Python generation and verification pipeline, a built-in AST analyzer, and an isolated Pyodide execution sandbox.

The main contributions are:

+ Formal mapping of IDEF0 to Python interfaces: ICOM flows and the decomposition tree define a strict bottom-up generation order and pure-function contracts.
+ Two-agent verification with AST checking: the pipeline separates the Generator Agent, the deterministic Pyodide AST filter, and the isolated Verifier Agent, which receives no generator chat history, with a repair limit of $K_max = 3$.
+ An integrated IDEF0 Studio environment: interactive topology checking, an eight-rule linter, `.rsf` import, SVG/PNG/ZIP export, and a sandbox for functions and `main.py`.
+ Experimental evaluation: a run on 16 IDEF0 models (55 diagrams, 158 blocks), analysis of ICOM annotation completeness, and comparison with monolithic Zero-Shot and Chain-of-Thought prompting on five software systems (73 blocks).

= Related Work

LLM-based program synthesis has progressed from generating individual functions from text descriptions @chen2021evaluating, @austin2021program, @li2022competition to structured Zero-Shot and Chain-of-Thought (CoT) strategies @brown2020language, @wei2022chain. Although these methods improve local logic, informal text prompts do not enforce subsystem boundaries, and interface consistency deteriorates as programs grow.

Iterative self-correction methods address generation errors. Self-Refine @madaan2023selfrefine and Reflexion @shinn2023reflexion rely on verbal feedback from the model, CRITIC @gou2024critic uses external verification tools, and CodeT @chen2023codet selects candidates with generated tests. Self-repair has limited effectiveness without an independent feedback signal @olausson2024selfrepair, while a separate LLM-as-a-Judge role reduces audit bias @zheng2023judging.

At the system level, MetaGPT @hong2024metagpt and ChatDev @qian2024chatdev organize development through natural-language dialogues among agents with assigned roles. Their textual specifications are difficult to validate formally and visually before generation. IDEF0 Studio applies modular decomposition @parnas1972criteria and reduces cognitive load @sweller1988cognitive through strict graphical notation @ieee1998idef0, @marca1988sadt. The engineer specifies architecture and flow contracts, and the LLM generates local functions subject to AST parsing and an independent audit.

= Formal Model of IDEF0 Decomposition

In IDEF0 @nist1993idef0, @ieee1998idef0, @marca1988sadt, each face of a functional block has a defined flow role (ICOM). Inputs ($I$, left) are the data transformed by the function. Controls ($C$, top) are rules, parameters, and constraints. Outputs ($O$, right) are returned results. Mechanisms ($M$, bottom) are resources, libraries, and implementers. A block $A_i$ is defined as

$ A_i = (N_i, I_i, C_i, O_i, M_i, D_i), $

where $N_i$ is the function name, $I_i$, $C_i$, $O_i$, and $M_i$ are sets of named arrows, and $D_i$ is the child decomposition diagram ($D_i = emptyset$ for a leaf block, otherwise a directed graph of child blocks supporting branches, merges, and feedback loops).

Boundary conservation @ieee1998idef0 requires the external ports of child diagram $D_i$ to correspond to the arrows $I_i union C_i union O_i union M_i$ of parent block $A_i$, except for explicitly marked tunneled arrows ( ) @nist1993idef0. This provides encapsulation and explicit dependency passing without hidden global state @parnas1972criteria. The arguments of function $A_i$ are

$ upright("Params")(A_i) = I_i union C_i union M_i, $

and its return value corresponds to $O_i$. The decomposition tree $T$ rooted at $A_0$ is traversed bottom-up in post-order so that every called subroutine has already been generated and checked:

$ sigma(A_i) = [sigma(A_(i,1)), sigma(A_(i,2)), dots, sigma(A_(i,k)), A_i]. $

= IDEF0 Studio Architecture and Two-Agent Pipeline

== Visual Editor, Import, and Linter

IDEF0 Studio runs on the web and desktop using React, TypeScript, and Tauri. It supports native OS file dialogs and diagram export to SVG, PNG, and ZIP. Figures 1 and 2 show the workspace with the A-0 context diagram and A0 decomposition.

#figure(image("images/01_context_diagram.png", width: 100%), caption: [A-0 context diagram in IDEF0 Studio])

#figure(image("images/02_decomposition_diagram.png", width: 100%), caption: [A0 decomposition diagram with ICOM arrows and the inspector])

Model quality is checked at three levels:

+ Interactive topology validation: magnetic snapping prevents invalid ICOM connections, including input into the right face, output from the left, top, or bottom face, and direct boundary-to-boundary arrows. The orthogonal router avoids block interiors, rounds corners with arcs, and keeps branch and merge nodes synchronized during edits.
+ Ramus `.rsf` import: the parser restores the hierarchy, blocks, flows, tunneling, and geometry from XML coordinate tables or the legacy `F_VISUAL_DATA` field.
+ Modular linter (`LinterRegistry`): the editor checks diagrams against nine rules of RD IDEF0–2000 / FIPS 183 (Table I) in real time and displays diagnostics in the tree, status bar, and diagnostics panel.

#figure(
  table(
    columns: (0.9fr, 0.9fr, 0.9fr, 2fr),
    inset: 2pt, stroke: (x: none, y: 0.35pt),
    table.header([Rule], [Category], [Severity], [Invariant]),
    [FR-LINT-01], [Syntax], [Warn./Error], [3–6 blocks per decomposition; sizes and A4 page],
    [FR-LINT-02], [Semantics], [Warning], [Control ($C$) and output ($O$) are present],
    [FR-LINT-03], [Geometry], [Error], [Orthogonality, ports on faces, and A4 bounds],
    [FR-LINT-04], [Semantics], [Warning], [Boundary flow balance accounting for tunneling ( )],
    [FR-LINT-05], [Geometry], [Error], [No overlap between segments and block bodies],
    [FR-LINT-06], [Semantics], [Error], [Connectivity: no dangling or through arrows],
    [FR-LINT-07], [Geometry], [Warning], [Arrows do not overlap labels],
    [FR-LINT-08], [Semantics], [Warning], [Required arrow label, possibly inherited from the trunk],
    [FR-LINT-09], [Syntax], [Error], [Unique functional block numbers within each diagram],
  ),
  caption: [Built-in static lint rules in IDEF0 Studio],
)

== Two-Agent Generation and Verification Pipeline

The code generation and verification pipeline (Fig. 3) separates generation, formal AST checking, and semantic audit into three independent stages. Algorithm 1 specifies their interaction.

#figure(image("images/03_pipeline_en.svg", width: 100%), caption: [Two-agent generation, AST checking, and verification pipeline])

#block(breakable: false)[
  *Algorithm 1. Two-Agent IDEF0 Generation and Verification*

  Input: tree $T$, models $M_"gen"$ and $M_"ver"$, limit $K_max = 3$. \
  Output: `main.py` and block statuses `{verified, warning}`.

  + Build the post-order sequence $sigma(A_0)$ and ICOM contracts.
  + Initialize history $H$ with the system prompt and plan.
  + For each block $A_i$ in $sigma(A_0)$:
  + $c_i <- M_"gen"(H, "Prompt"(A_i))$; update $H$.
  + For $k$ from 0 through $K_max$:
  + $R_"ast" <- "PyodideASTCheck"(c_i, A_i)$.
  + If $R_"ast" = emptyset$:
  + $("verdict", R_"ver") <- M_"ver"("IsolatedPrompt"(c_i, A_i))$.
  + If the verdict is `PASS`, mark the block `verified` and exit the repair loop.
  + $R_i <- R_"ast"$ if nonempty, otherwise $R_"ver"$.
  + If $k < K_max$: $c_i <- M_"gen"(H, "Repair"(A_i, R_i))$.
  + If the block remains unverified, mark it `warning` with $R_i$.
  + Assemble `main.py` and run the final `ast.parse(main.py)`.
]

a) Generator Agent ($M_"gen"$): It works in a single continuous conversation (temperature = 0.2), with automatic retries under API rate limiting and a configurable timeout. It receives the program plan in order $sigma(A_0)$ before synthesis, then receives each block prompt in sequence. Imports stay inside function bodies, and controls can have safe defaults:

```text
[Generator Agent system prompt]
You are a lead Python functional programming engineer.
Implement exactly one pure function per step:
1. Use snake_case names; keep all imports inside the function body.
2. Start with def <name>(...): and end with return ...
3. Use standard Python types and safe defaults for controls.
4. Do not use classes, global, side effects, or IDEF0/ICOM terms.
5. Call child functions with compatible types and return only code.
[Block A_i prompt] Step <i>/<N>: def <fn_name>(...): | Task: <name>
Parameters: <I_i, C_i, M_i> | Return: <O_i> | Children: <children>
```

b) Deterministic structural and AST filter: After Markdown is stripped, IDEF0 Studio checks code fragment $c_i$ with `ast.parse` and AST traversal in a Pyodide Web Worker (CPython in WebAssembly). It checks each block and the final `main.py` for syntax (with the line and column of a `SyntaxError`), absence of `ast.ClassDef` and `ast.Global`, a top-level `ast.FunctionDef` with the required name, an `ast.Return` in the function body excluding nested functions and lambdas, and `ast.Call` nodes for all required child functions. The CLI benchmark uses a structural checker for comparable constraints and validates the assembled `main.py` using standard `python3` and `ast.parse`.

c) Isolated Verifier Agent ($M_"ver"$): Code that passes the AST filter is audited at temperature = 0.0, with a separate system prompt and no generator chat history. The architecture supports a separate model and API gateway for cross-model verification:

```text
[Verifier Agent system prompt]
You are an independent Python auditor with no generation history. Check:
1) Every I, C, and M parameter is used or has a default.
2) The return value matches the expected O outputs.
3) The body calls all specified child functions.
4) There is no global state or hidden side effect.
Return strictly JSON: {"verdict": "PASS" | "FAIL", "issues": [...]}.
```

When the AST filter or $M_"ver"$ rejects code, findings $R_i$ are returned to the $M_"gen"$ conversation for up to $K_max = 3$ repair iterations @madaan2023selfrefine. Blocks that remain unresolved after three attempts receive a `warning` marker with a tooltip identifying the AST or LLM check, directing the engineer to the affected blocks.

== Isolated Python Execution Sandbox

IDEF0 Studio includes a Pyodide-based `PythonRunPanel` for testing generated code in two modes:

+ Run an individual block: the user provides positional or named arguments as JSON. The editor assembles the transitive closure of the block's child functions and displays the result, stdout, and stderr.
+ Run `main.py`: supports interactive `input()` using WebAssembly JSPI (`WebAssembly.Suspending/promising`), or predefined stdin in browsers without JSPI.

Generated code runs in a two-layer sandbox. A hidden `<iframe sandbox="allow-scripts">` without `allow-same-origin` prevents access to editor storage and Tauri IPC. A strict CSP (`default-src 'none'`) restricts the frame, which launches a Pyodide Blob Web Worker and communicates over `MessageChannel`. The execution limit is 20 seconds, paused while waiting for user input, with a 16 KB output cap.

== Illustrative Example: Handwritten Solution Recognition

Consider the handwritten solution recognition model (`handwritten-solution-ocr.json`, Table II). The pipeline first generates and checks leaf functions A1–A5, then generates the A0 coordinator, which connects them through consistent ICOM flows.

#figure(
  table(
    columns: (0.45fr, 1.25fr, 1fr, 1.15fr, 1fr),
    inset: 2pt, stroke: (x: none, y: 0.35pt),
    table.header([Code], [Block], [Inputs ($I$)], [Control ($C$) / Mechanism ($M$)], [Outputs ($O$)]),
    [A1], [Image capture], [Photo or text scan], [$C$: analysis algorithms], [Image],
    [A2], [Preprocessing (denoising)], [Image], [$C$: analysis algorithms], [Denoised image],
    [A3], [Text recognition], [Denoised image], [$C$: algorithms; $M$: OCR, problem database], [Recognized text],
    [A4], [Compare with reference answers], [Recognized text], [$C$: algorithms; $M$: OCR, problem database], [Text and score],
    [A5], [Prepare scored report], [Text and score], [$C$: analysis algorithms], [Digital text and score],
    [A0], [Recognize handwritten solutions], [Photo or text scan], [Calls A1–A5; A0-level $C$ and $M$], [Digital text and score],
  ),
  caption: [ICOM contracts for handwritten-solution-ocr],
)

= Experimental Evaluation

== Experimental Conditions and Model Corpus

The experiments used `korolev-k5` on the Bauman Moscow State Technical University AI Assistant platform @korolev2025bmstu (temperature = 0.2 for $M_"gen"$ and 0.0 for isolated $M_"ver"$, $K_max = 3$, syntax validation via `python3 ast.parse`).

The corpus comprises 16 IDEF0 models: two built-in reference examples and 14 applied or instructional models imported from Ramus `.rsf`. These cover matrix and geometric algorithms, machine learning, computer vision, Git automation, and scheduling. The fixed experimental snapshot contains 55 diagrams, 158 blocks (119 leaves and 39 composites), and 474 ICOM ports (3.00 per block). The offline benchmark (`--dry-run`) and 481 unit tests confirmed 100.0% assembly and satisfaction of structural invariants.

== Live Generation Results and Effect of Repair

Table III shows the live run on all 16 models. All 16 assembled `main.py` files (100.0%) passed `ast.parse`. On the first attempt, 96/158 blocks (60.8%) passed. Repair recovered 48 more blocks (+30.4 percentage points) over 113 iterations (0.72 per block), bringing independent verification to 91.1% (144/158). The remaining 14 blocks (8.9%) across six models were marked `warning` for engineer review.

#figure(
  table(
    columns: (2.6fr, 0.45fr, 0.65fr, 1.05fr, 0.5fr, 0.45fr),
    inset: 2pt, stroke: (x: none, y: 0.35pt),
    table.header([Model (.json)], [Diag.], [First pass], [Verified], [Repairs], [AST]),
    [example-model], [2], [2/5], [5/5 (100%)], [1.00], [OK],
    [fibonacci-matrix-model], [3], [5/7], [7/7 (100%)], [0.57], [OK],
    [automated-bug-fix-pipeline], [2], [7/7], [7/7 (100%)], [0.00], [OK],
    [cinema-trip-planner\*], [4], [6/13], [11/13 (85%)], [1.15], [OK],
    [classroom-schedule-optimizer], [2], [4/6], [6/6 (100%)], [0.50], [OK],
    [exam-proctoring-monitor], [2], [5/5], [5/5 (100%)], [0.00], [OK],
    [fibonacci-matrix-variant-a], [6], [12/17], [16/17 (94%)], [0.53], [OK],
    [fibonacci-matrix-variant-b\*], [3], [2/7], [4/7 (57%)], [2.00], [OK],
    [handwritten-solution-ocr], [2], [3/6], [6/6 (100%)], [0.50], [OK],
    [learning-recommender], [2], [4/5], [5/5 (100%)], [0.20], [OK],
    [ml-production-analytics], [3], [8/10], [10/10 (100%)], [0.30], [OK],
    [plane-points-bisector\*], [3], [2/8], [5/8 (63%)], [1.63], [OK],
    [program-error-fixer], [6], [14/16], [16/16 (100%)], [0.13], [OK],
    [schedule-management-system], [10], [20/32], [32/32 (100%)], [0.53], [OK],
    [triangle-radii-optimizer\*], [3], [2/9], [5/9 (56%)], [1.89], [OK],
    [weekly-grocery-planner\*], [2], [0/5], [4/5 (80%)], [1.40], [OK],
    [Total (16/16)], [55], [96/158], [144/158 (91.1%)], [0.72], [16/16],
  ),
  caption: [Live generation and verification results (korolev-k5; asterisk marks models with incomplete flows in the experimental snapshot)],
)

== Effect of ICOM Annotation Completeness

Analysis of the 14 warnings showed a clear association with diagram completeness (Table IV). Five imported `.rsf` models, marked with an asterisk, had incomplete or unlabeled inter-block flows in the experimental snapshot (42 blocks) and accounted for 92.9% (13/14) of warnings and 58.4% (66/113) of repair attempts. On the 11 fully annotated models (40 diagrams, 116 blocks), 99.1% (115/116) passed verification and repair costs were 3.8 times lower (0.41 versus 1.57 iterations per block). In this run, 31.0% of blocks (13/42) in diagrams with incomplete annotations and 0.9% (1/116) in fully annotated diagrams received warnings, confirming the contribution of the isolated verifier, which flags underspecified contracts instead of silently accepting them. After the experiment, the ICOM annotations of these diagrams were supplemented. The current catalog contains 16 models, 56 diagrams, 163 blocks, and 533 ICOM ports.

#figure(
  table(
    columns: (1.9fr, 0.5fr, 1fr, 1.05fr, 0.55fr),
    inset: 2pt, stroke: (x: none, y: 0.35pt),
    table.header([Model group], [Blocks], [First pass], [Verified], [Rep./block]),
    [Fully annotated (11 models)], [116], [84 (72.4%)], [115 (99.1%)], [0.41],
    [Incomplete flows (5 models)], [42], [12 (28.6%)], [29 (69.0%)], [1.57],
    [Full corpus (16 models)], [158], [96 (60.8%)], [144 (91.1%)], [0.72],
  ),
  caption: [Verification and repairs by ICOM annotation completeness],
)

== Comparison with Monolithic Approaches

On five software models (73 blocks), the IDEF0 approach was compared with monolithic Zero-Shot (M-ZS) @brown2020language and monolithic Chain-of-Thought (M-CoT) @wei2022chain using `korolev-k5` at temperature = 0.2. The monolithic prompts received the complete list of required functions and their ICOM descriptions in a single request. For M-ZS and M-CoT, a function counted if its body was nonempty, had a `return`, and contained no `pass`, `NotImplementedError`, or `TODO` stub. IDEF0 was evaluated against full independent contract verification. For `triangle-radii-optimizer`, a separate IDEF0 session yielded 8/9 verified blocks, within the run-to-run variability at temperature = 0.2.

#figure(
  table(
    columns: (2.4fr, 0.45fr, 0.85fr, 0.85fr, 0.85fr),
    inset: 2pt, stroke: (x: none, y: 0.35pt),
    table.header([Model (AST: 5/5 each)], [Blocks], [M-ZS], [M-CoT], [IDEF0]),
    [fibonacci-matrix-model], [7], [7/7], [6/7], [7/7],
    [fibonacci-matrix-variant-a], [17], [17/17], [17/17], [16/17],
    [plane-points-bisector\*], [8], [8/8], [7/8], [5/8],
    [triangle-radii-optimizer\*], [9], [1/9], [8/9], [8/9],
    [schedule-management-system], [32], [23/32], [24/32], [32/32],
    [Total (completeness, %)], [73], [56 (76.7%)], [62 (84.9%)], [68 (93.2%)],
  ),
  caption: [Comparison with monolithic approaches (korolev-k5)],
)

As Table V shows, all approaches achieved 100% syntax validity (`ast.parse` 5/5), but the monolithic approaches omitted functions even under the no-stub criterion. M-ZS implemented only 1/9 functions in `triangle-radii-optimizer` and 23/32 (71.9%) in the largest system, `schedule-management-system` (32 blocks, 10 diagrams), while M-CoT implemented 24/32 (75.0%) in that system. Two-agent IDEF0 generation reached 93.2% (68/73) overall and 100.0% (32/32) on the 32-block system. Its only deficit (5/8 on `plane-points-bisector`, marked with an asterisk) was due to the stricter semantic checks on underspecified flows.

== Checking Compliance with IDEF0 Controls

The experiment used an IDEF0 functional model called “Data Sorting.” It consists of two sequential blocks. The first (A1) takes an array of strings and sorts them in ascending order by the sum of the digits in each string. The second (A2) takes the output of A1 and sorts the strings in ascending order by their first letter. The control arrow for A1 specifies bubble sort, and the control arrow for A2 specifies insertion sort.

Both generation and verification used `korolev-k5`. The verifier received the code without the generation history. The generator implemented both algorithms on the first attempt, and the verifier accepted both functions. The explicit implementations were then replaced with calls to `sorted()` while preserving the function signatures and sort keys. For each block, the outputs were checked for agreement on five inputs, including cases with equal sort keys.

The verifier rejected both substitutions. In each case, it identified the use of `sorted()` in place of the specified algorithm. After receiving the feedback, the generator restored the required algorithm in one attempt per block. Code inspection confirmed that the algorithms had been restored, and rerunning the same inputs confirmed that the outputs still matched. The verifier accepted both repaired functions.

= Discussion and Threats to Validity

== Human-in-the-Loop

In a free-form dialogue with an AI assistant, a developer must reconstruct the architecture from hundreds of lines of code @vaithilingam2022expectation, @barke2023grounded. IDEF0 Studio uses the visual diagram as a shared contract between engineer and model:

+ The engineer designs the decomposition and uses the eight-rule linter to correct diagram errors before generation.
+ The Generator Agent implements local functions from ICOM contracts.
+ The Pyodide AST analyzer and the isolated verifier reduce the share of blocks requiring review from 39.2% to 8.9%, or to 0.9% on fully annotated diagrams.
+ The engineer reviews blocks marked `warning` and can run individual functions or `main.py` in the Pyodide sandbox.

Compared with text-based multi-agent systems @hong2024metagpt, @qian2024chatdev, deterministic traversal of the IDEF0 graph makes the structure reproducible and prevents uncontrolled interface divergence.

== Threats to Validity and Limitations

- Dependence on diagram quality: incomplete flows reduced verification from 99.1% to 69.0%, making ICOM annotation completeness critical.
- Overhead: a separate verifier call and the repair loop (0.41–0.72 iterations per block) increase execution time and API calls compared with single-pass synthesis.
- Scope of automatic evaluation: the method measures `ast.parse` validity, AST structure, and independent ICOM audit. It does not automatically run unit-test suites (Execution Accuracy / `pass@k`) or perform static type inference (`mypy`/`pyright`). The Pyodide sandbox currently supports manual review by the engineer.
- External validity: live evaluation used only `korolev-k5`. Generalizing to other LLM families and heterogeneous pairs ($M_"gen" != M_"ver"$) requires a separate evaluation.

= Conclusion

IDEF0 Studio uses functional IDEF0 diagrams to guide LLM-based synthesis of multi-module Python programs. Its eight-rule linter, bottom-up decomposition traversal, built-in Pyodide AST checking, isolated verifier with repair, and interactive execution sandbox give the engineer visibility into the program architecture. On 16 models (55 diagrams, 158 blocks), 100.0% of assembled programs passed `ast.parse`, 91.1% of blocks passed verification overall, and 99.1% passed on the 11 fully annotated models. On five software systems, IDEF0 reached 93.2% completeness compared with 76.7% for monolithic Zero-Shot and 84.9% for Chain-of-Thought. On the 32-block system, the corresponding results were 100.0%, 71.9%, and 75.0%. Future work includes automatic unit-test generation and Execution Accuracy evaluation in Pyodide, cross-model verification with different LLMs, and support for other programming languages.
