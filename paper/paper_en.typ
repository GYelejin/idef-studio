#import "@preview/charged-ieee:0.1.4": ieee

#show: ieee.with(
  title: [Software Code Generation from Functional IDEF0 Diagrams Using Large Language Models],
  abstract: [
    Large language models (LLMs) reliably synthesize isolated functions, yet generating multi-module programs in a single prompt frequently leads to interface drift, mismatched signatures, and broken inter-module dependencies. This paper presents IDEF0 Studio, an integrated visual modeling and synthesis environment that leverages IDEF0 functional diagrams as a formal architectural scaffold for incremental Python code generation. The environment maps Input--Control--Output--Mechanism (ICOM) arrows to pure function contracts, validates diagram integrity with nine static linter rules, and traverses the decomposition hierarchy bottom-up. Each functional block is processed by a dual-agent pipeline comprising a stateful Generator Agent, an embedded Pyodide-based Python AST analyzer, and a stateless Verifier Agent operating without generation history inside a bounded repair loop (up to three iterations); generated functions and the assembled `main.py` can be tested directly in a double-isolated Pyodide execution sandbox. Deterministic offline checks on 16 IDEF0 models (55 diagrams, 158 blocks, 474 ICOM ports) and 542 unit tests achieved 100.0% assembly validity. In console evaluation (`korolev-k5`), all 16 assembled files passed `ast.parse`; the repair loop raised independent verification from 60.8% (96/158) to 91.1% (144/158) overall, reaching 99.1% (115/116) on 11 fully annotated models at 0.41 repair iterations per block. Across five software systems (73 blocks), the IDEF0-guided pipeline attained 93.2% completeness versus 76.7% for monolithic Zero-Shot and 84.9% for Chain-of-Thought (and 100.0% on the largest 32-block system). In a targeted control-compliance test, the verifier detected both behavior-preserving substitutions of sorting algorithms with `sorted()` (2/2), and the generator restored the specified algorithms in one repair iteration per block.
  ],
  authors: (
    (
      name: "Marina Yu. Baryshnikova",
      department: [Department of Software Engineering and Information Technology],
      organization: [Bauman Moscow State Technical University],
      location: [Moscow, Russia],
      email: "baryshnikovam@bmstu.ru",
    ),
    (
      name: "Artem P. Kulichenkov",
      department: [Department of Software Engineering and Information Technology],
      organization: [Bauman Moscow State Technical University],
      location: [Moscow, Russia],
      email: "kulichenkovap@student.bmstu.ru",
    ),
    (
      name: "Artem S. Zinin",
      department: [Department of Software Engineering and Information Technology],
      organization: [Bauman Moscow State Technical University],
      location: [Moscow, Russia],
      email: "zininas@student.bmstu.ru",
    ),
    (
      name: "Arseniy G. Batuev",
      department: [Department of Software Engineering and Information Technology],
      organization: [Bauman Moscow State Technical University],
      location: [Moscow, Russia],
      email: "batuevag@student.bmstu.ru",
    ),
    (
      name: "Nikita M. Sklyar",
      department: [Department of Software Engineering and Information Technology],
      organization: [Bauman Moscow State Technical University],
      location: [Moscow, Russia],
      email: "sklyarnm@student.bmstu.ru",
    ),
    (
      name: "Fedor M. Panov",
      department: [Department of Software Engineering and Information Technology],
      organization: [Bauman Moscow State Technical University],
      location: [Moscow, Russia],
      email: "panovfm@student.bmstu.ru",
    ),
  ),
  index-terms: (
    "generative AI",
    "trustworthy AI",
    "functional decomposition",
    "IDEF0",
    "code synthesis",
    "dual-agent verification",
    "human-in-the-loop",
    "Pyodide",
  ),
  bibliography: bibliography("refs.bib"),
)

#set text(font: ("Libertinus Serif", "Liberation Serif"), lang: "en")
#set math.equation(numbering: "(1)")
#set list(spacing: 0.42em)
#set enum(spacing: 0.42em)
#show raw.where(block: true): set text(font: ("DejaVu Sans Mono", "Liberation Mono"), size: 6.7pt)
#show raw.where(block: true): set par(leading: 0.44em)
#show table: set text(size: 7.4pt)
#show table.cell: set par(justify: false)
#show figure: set block(above: 0.85em, below: 0.85em)
#show figure.where(kind: image): set figure(supplement: [Fig.])
#show figure.where(kind: table): set figure(supplement: [Table])

= Introduction

Large language models (LLMs) have achieved strong performance on isolated algorithmic benchmarks and single-function synthesis @chen2021evaluating @austin2021program @li2022competition. However, empirical studies of developer workflows show that when building multi-module software systems with AI assistants, engineers spend a substantial portion of their time reading, auditing, and correcting generated code @vaithilingam2022expectation @barke2023grounded. Dependable software requires explicit modularity, well-defined interfaces, and consistent composition of subroutines @parnas1972criteria.

Specifying a complex program in a single monolithic prompt imposes high cognitive and contextual load @sweller1988cognitive. Because autoregressive transformers emit tokens sequentially @vaswani2017attention whereas software architectures are hierarchical, long single-shot completions tend to omit subroutines, insert placeholder stubs, rename parameters, and break call contracts @gou2024critic. A second fundamental obstacle is the unreliability of in-context self-checking: when one model generates and critiques code within the same dialogue, conversational inertia biases it toward confirming its own mistakes @madaan2023selfrefine @olausson2024selfrepair, motivating the separation of synthesis from independent and tool-assisted verification @zheng2023judging @chen2023codet.

In this paper, we adopt the IDEF0 functional modeling methodology @ross1977structured @nist1993idef0 @ieee1998idef0 as a formal contract layer between the engineer and the LLM. We developed *IDEF0 Studio*, a cross-platform web and desktop environment (React, TypeScript, Tauri) that combines a visual diagram editor with Ramus `.rsf` import, a nine-rule static linter, a dual-agent Python synthesis and verification pipeline, an embedded Pyodide AST analyzer, and an isolated execution sandbox.

Our primary contributions are:
+ *Formal IDEF0-to-Python Mapping:* translating ICOM arrows and hierarchical decomposition trees into a bottom-up synthesis order and pure function interface contracts.
+ *Dual-Agent Verification with AST Control:* combining a stateful Generator Agent, a deterministic Pyodide AST filter, and a stateless Verifier Agent without chat history inside a bounded repair loop ($K_"max" = 3$).
+ *Integrated IDEF0 Studio Environment:* real-time topological validation, a nine-rule linter, draft autosave with structural staleness tracking, `.rsf` import, SVG/PNG/ZIP export, and sandboxed trial execution of functions and `main.py`.
+ *Empirical Evaluation:* evaluation across 16 models (55 diagrams, 158 blocks), sensitivity analysis of ICOM completeness, comparison against monolithic Zero-Shot and Chain-of-Thought baselines (73 blocks), and a targeted control-arrow compliance test.

= Related Work

LLM-based code generation has evolved from single-function synthesis @chen2021evaluating @austin2021program @li2022competition to structured prompting techniques such as Zero-Shot and Chain-of-Thought (CoT) @brown2020language @wei2022chain. While CoT improves local reasoning, informal natural-language prompts do not enforce strict module boundaries, causing interface consistency to degrade as system size grows.

To reduce defects, iterative refinement methods such as Self-Refine @madaan2023selfrefine and Reflexion @shinn2023reflexion feed verbal critiques back to the model, CRITIC @gou2024critic incorporates external verification tools, and CodeT @chen2023codet filters candidates via generated tests. Nonetheless, @olausson2024selfrepair demonstrated that self-repair without an independent verification signal yields limited gains, whereas separating the evaluator role (`LLM-as-a-Judge`) @zheng2023judging mitigates confirmation bias.

At the system level, multi-agent frameworks such as MetaGPT @hong2024metagpt and ChatDev @qian2024chatdev coordinate software development through role-based natural-language dialogues. However, free-form textual handoffs between agents are difficult to audit formally before coding. By contrast, IDEF0 Studio builds on modular decomposition @parnas1972criteria and cognitive load reduction @sweller1988cognitive using the formal graphical notation of IDEF0 @marca1988sadt @ieee1998idef0: the engineer fixes the architecture and flow contracts visually, while the LLM implements local functions under combined AST and stateless semantic verification.

= Formal IDEF0 Decomposition Model

In the IDEF0 standard @marca1988sadt @nist1993idef0 @ieee1998idef0, each face of a functional block corresponds to a distinct semantic role (ICOM): *Inputs* ($I$, left) represent transformed data; *Controls* ($C$, top) specify rules, algorithms, and constraints; *Outputs* ($O$, right) define returned results; and *Mechanisms* ($M$, bottom) denote resources, libraries, or executors. Formally, each block $A_i$ is represented as a tuple:
$ A_i = (N_i, I_i, C_i, O_i, M_i, D_i), $
where $N_i$ is the function name, $I_i, C_i, O_i, M_i$ are sets of labeled flows attached to the corresponding faces, and $D_i$ is the child decomposition diagram ($D_i = emptyset$ for a leaf block; otherwise, $D_i$ is a directed graph of child blocks supporting branch/merge junctions and feedback loops).

Boundary conservation @ieee1998idef0 requires every external port of $D_i$ to align with the arrows in $I_i union C_i union O_i union M_i$ of parent block $A_i$, except for explicitly tunneled arrows `( )` permitted by FIPS 183 @nist1993idef0. In software engineering terms, this enforces encapsulation and explicit dependency passing without hidden global state @parnas1972criteria. For code synthesis, the parameter set of function $A_i$ is defined as
$ upright("Params")(A_i) = I_i union C_i union M_i, $
and its return specification is given by $O_i$. To ensure that every callee is synthesized and verified before its caller, the decomposition tree $T$ rooted at context block $A_0$ is traversed bottom-up (post-order):
$ sigma(A_i) = [sigma(A_(i,1)), sigma(A_(i,2)), dots, sigma(A_(i,k)), A_i]. $

= IDEF0 Studio Architecture and Dual-Agent Pipeline

== Visual Editor, Model Import, and Static Linter

IDEF0 Studio is implemented as a web and desktop application in React, TypeScript, and Tauri, offering native OS file dialogs, project and generation draft autosave with structural change detection, responsive layout adaptation, and diagram export to SVG, PNG (with automated non-overlapping text layout), and batch ZIP archives. The editor workspace showing context diagram `A-0` and decomposition `A0` is illustrated in @fig:context and @fig:decomp.

#figure(
  image("images/01_context_diagram.png", width: 88%),
  caption: [Context diagram A-0 in the IDEF0 Studio editor],
) <fig:context>

#figure(
  image("images/02_decomposition_diagram.png", width: 88%),
  caption: [Decomposition diagram A0 with ICOM flows, branches, and inspector],
) <fig:decomp>

Model quality is enforced at three levels:
+ *Interactive Topological Validation:* magnetic snapping prevents illegal ICOM attachments during drawing (e.g., entering a right face, exiting left/top/bottom faces, or direct border-to-border lines). An orthogonal router avoids block obstacles, rounds bends with arcs, repairs block-port routes, and synchronizes branch/merge junctions during edits.
+ *Ramus `.rsf` Import:* a built-in archive parser reconstructs diagrams, blocks, flows, tunneling, and geometry from both XML coordinate tables and legacy `F_VISUAL_DATA` binary records.
+ *Modular Linter (`LinterRegistry`):* continuously checks diagrams against nine FIPS 183 / IDEF0 rules (@tab:linter) and reports issues in the diagram tree, status bar, and diagnostics drawer.

#figure(
  table(
    columns: (0.64fr, 0.56fr, 0.52fr, 2.24fr),
    inset: 2.2pt,
    stroke: (x, y) => if y == 0 { (top: 0.8pt, bottom: 0.8pt) } else if y == 9 { (bottom: 0.8pt) } else { none },
    align: (left, left, center, left),
    table.header([*Rule*], [*Category*], [*Severity*], [*Checked Invariant*]),
    [`FR-LINT-01`], [Syntax], [Warn/Err], [3--6 blocks per decomposition; sizes and A4 bounds],
    [`FR-LINT-02`], [Semantics], [Warning], [Every block has at least one Control ($C$) and Output ($O$)],
    [`FR-LINT-03`], [Geometry], [Error], [Orthogonality, ports on block faces, within A4 sheet],
    [`FR-LINT-04`], [Semantics], [Warning], [Parent--child boundary balance respecting `( )` tunnels],
    [`FR-LINT-05`], [Geometry], [Error], [No collinear segment overlaps or block-body crossings],
    [`FR-LINT-06`], [Semantics], [Error], [Graph connectivity: no unattached or passthrough arrows],
    [`FR-LINT-07`], [Geometry], [Warning], [No arrow text labels overlapping arrow segments],
    [`FR-LINT-08`], [Semantics], [Warning], [Every arrow has an explicit or trunk-inherited label],
    [`FR-LINT-09`], [Syntax], [Error], [Unique block node numbers within a diagram],
  ),
  caption: [Built-in static linter rules in IDEF0 Studio],
) <tab:linter>

== Dual-Agent Generation and Verification Pipeline

The synthesis and verification pipeline (@fig:pipeline) separates code generation, deterministic AST checking, and semantic auditing into three sequential gates, formalized in Algorithm 1.

#figure(
  // Note: replace with "images/03_pipeline_en.svg" or "images/03_pipeline_ru.svg" if named differently
  image("images/03_pipeline_en.svg", width: 94%),
  caption: [Dual-agent code generation, AST filtering, and isolated verification pipeline],
) <fig:pipeline>

#block(
  width: 100%,
  breakable: false,
  stroke: (top: 0.8pt, bottom: 0.8pt),
  inset: (y: 4pt, x: 2pt),
  [
    #set text(size: 7.3pt)
    #set par(leading: 0.45em, justify: false)
    *Algorithm 1.* IDEF0-Guided Dual-Agent Synthesis and Verification \
    #line(length: 100%, stroke: 0.4pt)
    *Input:* tree $T$, models $M_"gen"$, $M_"ver"$, repair limit $K_"max" = 3$. \
    *Output:* assembled `main.py`, block statuses `{verified, warning}`. \
    1. Compute post-order sequence $sigma(A_0)$ and ICOM contracts. \
    2. Initialize dialogue history $H$ with system prompt and overview. \
    3. *For each* block $A_i in sigma(A_0)$: \
    4. #h(1.1em) $c_i <- M_"gen"(H, "Prompt"(A_i))$; append to $H$. \
    5. #h(1.1em) *For* $k <- 0$ *to* $K_"max"$: \
    6. #h(2.2em) $R_"ast" <- "PyodideASTCheck"(c_i, A_i)$ \
    7. #h(2.2em) *If* $R_"ast" = emptyset$: \
    8. #h(3.3em) $("verdict", R_"ver") <- M_"ver"("IsolatedPrompt"(c_i, A_i))$ \
    9. #h(3.3em) *If* $"verdict" = "PASS"$: mark `verified`; *break*. \
    10. #h(2.2em) $R_i <- R_"ast"$ (if $R_"ast" != emptyset$) else $R_"ver"$. \
    11. #h(2.2em) *If* $k < K_"max"$: $c_i <- M_"gen"(H, "Repair"(A_i, R_i))$. \
    12. #h(1.1em) *If* unverified: mark `warning` with diagnostics $R_i$. \
    13. Assemble `main.py` and run final `ast.parse(main.py)`.
  ]
)

=== Generator Agent ($M_"gen"$)
Operates in a single continuous dialogue (`temperature = 0.2`) with automatic rate-limit retries and configurable timeouts. After receiving the full post-order module plan, it generates one pure function per block with explicit ICOM flow roles and local in-body imports (prompts below are translated from the Russian templates used in the codebase):

````text
[Generator Agent System Prompt]
You are a senior Python functional programming engineer.
Implement exactly one pure function per step:
1. Use snake_case names; put imports INSIDE the body.
2. Start with `def <name>(...):` and end with `return`.
3. Standard Python types; safe defaults for controls.
4. No classes, globals, side effects, or IDEF0/ICOM.
5. Call child functions cleanly; return ONLY Python.

[Block A_i User Prompt]
Step <i>/<N>: write `def <fn_name>(...):` (<purpose>)
Inputs: <I_i> | Controls: <C_i> | Mechanisms: <M_i>
Expected outputs: <O_i> | Child calls: <children>
````

=== Deterministic Structural and AST Filter
After stripping Markdown fences, each candidate $c_i$ undergoes deterministic verification. Inside IDEF0 Studio, an embedded *Pyodide Web Worker* (CPython in WebAssembly) runs `ast.parse` and AST traversal on every block and on the assembled `main.py`, checking: (1) Python syntax with line/column diagnostics on `SyntaxError`; (2) absence of `ast.ClassDef` and `ast.Global`; (3) presence of a top-level `ast.FunctionDef` matching the prescribed name; (4) at least one `ast.Return` directly in the function body (ignoring nested definitions and lambdas); and (5) explicit `ast.Call` invocations of all child functions. In the reproducible console benchmark harness, equivalent structural checks run per block and `python3` (`ast.parse`) validates every assembled `main.py`.

=== Isolated Verifier Agent ($M_"ver"$)
Code passing the AST filter is audited by an independent agent (`temperature = 0.0`) invoked **without the generator's chat history** and with a dedicated auditor prompt. The architecture supports configuring a separate API endpoint and model for $M_"ver"$ to enable cross-model auditing:

````text
[Verifier Agent System Prompt]
Independent Python auditor (no generation history):
1) all I, C, M parameters are used (or have defaults);
2) the return value matches expected outputs O;
3) all specified child functions are invoked in body;
4) no global variables or hidden side effects.
JSON only: {"verdict":"PASS"|"FAIL", "issues":[...]}.

[Verifier Agent User Prompt]
Function: <fn_name> (task: "<block name>")
Inputs: <I_i> | Controls: <C_i> | Mechanisms: <M_i>
Outputs: <O_i> | Children: <children> | Code: <c_i>
````

Whenever either the AST filter or $M_"ver"$ rejects a candidate, the diagnostic list $R_i$ is fed back to $M_"gen"$ for targeted repair (up to $K_"max" = 3$ iterations @madaan2023selfrefine). Blocks still failing after three repairs are marked `warning` in the UI with a tooltip naming the source (`AST` or `LLM verification`), focusing human inspection strictly on unresolved nodes.

== Sandboxed Python Execution

To inspect runtime behavior without leaving the editor, IDEF0 Studio embeds a Pyodide execution panel (`PythonRunPanel`) supporting two modes:
+ *Single-Block Trial Run:* the engineer supplies positional or keyword arguments in JSON, while the studio automatically bundles the transitive closure of child function definitions and displays return values, `stdout`, and `stderr`.
+ *Full `main.py` Execution:* supports interactive `input()` via WebAssembly JSPI (`WebAssembly.Suspending`/`promising`) or pre-supplied `stdin` in browsers without JSPI.

Because LLM-generated code is untrusted, execution runs inside a double-isolated sandbox: a hidden `<iframe sandbox="allow-scripts">` **without** `allow-same-origin` (blocking access to editor storage and Tauri IPC) and with a strict CSP (`default-src 'none'`) spawns a Blob Web Worker hosting Pyodide over `MessageChannel`. Runs are bounded by a 20-second timeout (paused while awaiting user input) and a 16 KB output cap.

== Illustrative Case Study: Handwritten Solution Recognition

As a concrete example, consider the model "Handwritten Solution Recognition" (`handwritten-solution-ocr`, @tab:case). The pipeline first synthesizes and independently verifies leaf functions `A1`--`A5` and then generates coordinator `A0`, wiring all five stages under consistent ICOM contracts.

#figure(
  table(
    columns: (0.34fr, 1.00fr, 0.90fr, 1.24fr, 0.92fr),
    inset: 2.3pt,
    stroke: (x, y) => if y == 0 { (top: 0.8pt, bottom: 0.8pt) } else if y == 6 { (bottom: 0.8pt) } else { none },
    align: (center, left, left, left, left),
    table.header([*Code*], [*Block*], [*Inputs ($I$)*], [*Controls ($C$) / Mech. ($M$)*], [*Outputs ($O$)*]),
    [`A1`], [Image capture], [Photo or text scan], [$C$: Analysis algorithms], [Image],
    [`A2`], [Noise filtering], [Image], [$C$: Analysis algorithms], [Denoised image],
    [`A3`], [Text recognition], [Denoised image], [$C$: Algorithms; $M$: OCR, task DB], [Recognized text],
    [`A4`], [Reference matching], [Recognized text], [$C$: Algorithms; $M$: OCR, task DB], [Text and score],
    [`A5`], [Score report], [Text and score], [$C$: Analysis algorithms], [Digital text & score],
    [`A0`], [Solution recognition], [Photo or text scan], [Calls `A1`--`A5`; A0 $C, M$], [Digital text & score],
  ),
  caption: [ICOM contracts of the "Handwritten Solution Recognition" model],
) <tab:case>

= Experimental Evaluation

== Experimental Setup and Model Corpus

All experiments were conducted using `korolev-k5` on the BMSTU AI Assistant platform @korolev2025bmstu (`temperature = 0.2` for $M_"gen"$, `0.0` for stateless $M_"ver"$, $K_"max" = 3$, syntax checked with `python3` `ast.parse`). The primary benchmark corpus comprises 16 IDEF0 models (2 native reference models and 14 applied/academic models imported from Ramus `.rsf`), spanning matrix and geometric algorithms, machine learning, computer vision, Git automation, and scheduling. The frozen benchmark snapshot contains 55 diagrams, 158 blocks (119 leaf, 39 composite), and 474 bound ICOM ports (3.00 per block). An additional targeted model, "Data Sorting" (`sortirovki.rsf`), was used to test compliance with algorithmic Control arrows. Deterministic offline runs (`--dry-run`) and 542 unit tests confirmed 100.0% assembly and traversal invariants.

== Synthesis Results and Impact of the Repair Loop

Results across all 16 models are summarized in @tab:live. Every assembled `main.py` (16/16, 100.0%) passed `ast.parse`. On the first pass, 96/158 blocks (60.8%) cleared structural checks and stateless auditing; the bounded repair loop recovered another 48 blocks (+30.4%) over 113 iterations (0.72 per block), reaching **91.1% (144/158)** independently verified modules. The remaining 14 blocks (8.9%) across six models were isolated with `warning` flags for human review.

#figure(
  table(
    columns: (1.52fr, 0.34fr, 0.44fr, 0.78fr, 0.36fr, 0.34fr),
    inset: 2.1pt,
    stroke: (x, y) => if y == 0 { (top: 0.8pt, bottom: 0.8pt) } else if y == 17 { (top: 0.5pt, bottom: 0.8pt) } else { none },
    align: (left, center, center, center, center, center),
    table.header([*Model*], [*Diag.*], [*1st Pass*], [*Verified*], [*Rep.*], [*AST*]),
    [`example-model`], [2], [2/5], [5/5 (100%)], [1.00], [OK],
    [`fibonacci-matrix-model`], [3], [5/7], [7/7 (100%)], [0.57], [OK],
    [`automated-bug-fix-pipeline`], [2], [7/7], [7/7 (100%)], [0.00], [OK],
    [`cinema-trip-planner`\*], [4], [6/13], [11/13 (85%)], [1.15], [OK],
    [`classroom-schedule-optimizer`], [2], [4/6], [6/6 (100%)], [0.50], [OK],
    [`exam-proctoring-monitor`], [2], [5/5], [5/5 (100%)], [0.00], [OK],
    [`fibonacci-matrix-variant-a`], [6], [12/17], [16/17 (94%)], [0.53], [OK],
    [`fibonacci-matrix-variant-b`\*], [3], [2/7], [4/7 (57%)], [2.00], [OK],
    [`handwritten-solution-ocr`], [2], [3/6], [6/6 (100%)], [0.50], [OK],
    [`learning-recommender`], [2], [4/5], [5/5 (100%)], [0.20], [OK],
    [`ml-production-analytics`], [3], [8/10], [10/10 (100%)], [0.30], [OK],
    [`plane-points-bisector`\*], [3], [2/8], [5/8 (63%)], [1.63], [OK],
    [`program-error-fixer`], [6], [14/16], [16/16 (100%)], [0.13], [OK],
    [`schedule-management-system`], [10], [20/32], [32/32 (100%)], [0.53], [OK],
    [`triangle-radii-optimizer`\*], [3], [2/9], [5/9 (56%)], [1.89], [OK],
    [`weekly-grocery-planner`\*], [2], [0/5], [4/5 (80%)], [1.40], [OK],
    [*Total (16/16)*], [*55*], [*96/158*], [*144/158 (91.1%)*], [*0.72*], [*16/16*],
  ),
  caption: [Console synthesis and verification results (`korolev-k5`; \* — models with incomplete flows in the evaluated snapshot)],
) <tab:live>

== Impact of ICOM Specification Completeness

Inspecting the 14 `warning` blocks revealed a clear dependence on diagram completeness (@tab:ablation): **92.9% (13/14)** of all warnings and 58.4% (66/113) of all repair iterations occurred on five imported `.rsf` models (marked `*`) that contained missing or unlabeled inter-block arrows in the evaluated snapshot (42 blocks). On the 11 fully annotated models (40 diagrams, 116 blocks), verification reached **99.1% (115/116)** while cutting repair iterations by 3.8× (**0.41** vs. **1.57**). Warnings flagged 31.0% (13/42) of underspecified blocks versus only 0.9% (1/116) on complete diagrams, confirming that the isolated verifier reliably surfaces underspecified contracts instead of silently accepting empty stubs. Following the benchmark, those five models were enriched in the studio catalog, which now contains 16 models, 56 diagrams, 163 blocks, and 533 ICOM ports.

#figure(
  table(
    columns: (1.42fr, 0.40fr, 0.72fr, 0.76fr, 0.56fr),
    inset: 2.4pt,
    stroke: (x, y) => if y == 0 { (top: 0.8pt, bottom: 0.8pt) } else if y == 3 { (top: 0.5pt, bottom: 0.8pt) } else { none },
    align: (left, center, center, center, center),
    table.header([*Model Group*], [*Blocks*], [*1st Pass*], [*Verified*], [*Rep./blk*]),
    [Fully annotated (11 models)], [116], [84 (72.4%)], [115 (99.1%)], [0.41],
    [Incomplete flows (5 models)], [42], [12 (28.6%)], [29 (69.0%)], [1.57],
    [*Full corpus (16 models)*], [*158*], [*96 (60.8%)*], [*144 (91.1%)*], [*0.72*],
  ),
  caption: [Verification rate and repair effort by ICOM annotation completeness],
) <tab:ablation>

== Comparison with Monolithic Prompting Baselines

On five software models (73 blocks), we compared our IDEF0 pipeline on `korolev-k5` (`temperature = 0.2`) against *Monolithic Zero-Shot (M-ZS)* @brown2020language and *Monolithic Chain-of-Thought (M-CoT)* @wei2022chain, both given the complete list of required functions and ICOM descriptions in a single prompt. For M-ZS and M-CoT, a function counted as implemented if it had a non-empty body with a `return` statement and no `pass`/`NotImplementedError`/`TODO` stubs, whereas IDEF0 was held to the *strictly stronger* criterion of passing full stateless ICOM verification (the `triangle-radii-optimizer` comparison ran in a separate session and yielded 8/9 verified blocks within sampling variance at `temperature = 0.2`).

#figure(
  table(
    columns: (1.58fr, 0.34fr, 0.62fr, 0.62fr, 0.64fr),
    inset: 2.3pt,
    stroke: (x, y) => if y == 0 { (top: 0.8pt, bottom: 0.8pt) } else if y == 6 { (top: 0.5pt, bottom: 0.8pt) } else { none },
    align: (left, center, center, center, center),
    table.header([*Model (AST: 5/5 for all)*], [*Blk.*], [*M-ZS*], [*M-CoT*], [*IDEF0*]),
    [`fibonacci-matrix-model`], [7], [7/7], [6/7], [7/7],
    [`fibonacci-matrix-variant-a`], [17], [17/17], [17/17], [16/17],
    [`plane-points-bisector`\*], [8], [8/8], [7/8], [5/8],
    [`triangle-radii-optimizer`\*], [9], [1/9], [8/9], [8/9],
    [`schedule-management-system`], [32], [23/32], [24/32], [32/32],
    [*Total (completeness, %)*], [*73*], [*56 (76.7%)*], [*62 (84.9%)*], [*68 (93.2%)*],
  ),
  caption: [Comparison against monolithic baselines on five systems (`korolev-k5`)],
) <tab:compare>

As shown in @tab:compare, although all three strategies achieved 5/5 `ast.parse` validity, monolithic baselines dropped required functions even under the softer non-stub bar: M-ZS implemented only 1/9 functions on `triangle-radii-optimizer` and 23/32 (71.9%) on the largest 32-block system (`schedule-management-system`, 10 diagrams), while M-CoT reached 24/32 (75.0%). Dual-agent IDEF0 achieved **93.2% (68/73)** overall and **100.0% (32/32)** on the 32-block system; the sole deficit (`5/8` on `plane-points-bisector*`) stems from stricter semantic scrutiny of underspecified arrows.

== Control-Arrow Compliance Verification

To test whether the stateless verifier enforces algorithmic constraints specified by Control arrows ($C$) rather than merely checking input--output plausibility, we conducted a targeted test on the "Data Sorting" model (`sortirovki.rsf`), where block `A1` sorts strings using bubble sort by digit sum and block `A2` sorts the result using insertion sort by the first character.

On `korolev-k5`, both algorithms were implemented on the first pass and approved by the isolated verifier. Both bodies were then replaced with Python's built-in `sorted()`, preserving exact signatures and sort keys; identical outputs were verified on five inputs per block, including equal keys. Despite behavioral equivalence, the verifier detected both substitutions (2/2). Guided by its issues, the generator restored bubble sort and insertion sort in one repair iteration per block, confirmed by code inspection, re-checking on the same five inputs, and passing final verification.

= Discussion and Threats to Validity

== Human-in-the-Loop Workflow

Unlike open-ended chat assistants where engineers must reconstruct architecture from hundreds of generated lines @vaithilingam2022expectation @barke2023grounded, IDEF0 Studio turns the visual diagram into a shared contract between human and model:
+ the engineer designs the decomposition and resolves structural defects with the nine-rule linter prior to synthesis;
+ the Generator Agent implements local functions strictly within ICOM boundaries;
+ the Pyodide AST analyzer and isolated verifier shrink the review surface from 39.2% to 8.9% (0.9% on complete models);
+ the engineer inspects only `warning`-flagged nodes and validates functions or `main.py` interactively in the Pyodide sandbox.

Compared to free-form multi-agent dialogues @hong2024metagpt @qian2024chatdev, deterministic graph traversal guarantees reproducible modularity and prevents uncontrolled interface drift.

== Limitations and Threats to Validity

- *Diagram Quality Sensitivity:* missing flows reduced verification from 99.1% to 69.0%, underscoring that complete ICOM annotation is essential.
- *Verification Overhead:* invoking a stateless verifier per block plus repair iterations (0.41--0.72 per block) increases API latency and token consumption over single-shot prompting.
- *Evaluation Scope:* the main harness measures `ast.parse`, AST structure, and stateless ICOM auditing rather than automated test-suite execution (Execution Accuracy / `pass@k`) or static type checking (`mypy`/`pyright`); the control-compliance test was a targeted two-block qualitative evaluation with manual 5-input checks, and the Pyodide sandbox currently serves interactive debugging.
- *Fixed Base LLM:* to isolate the architectural contribution of IDEF0 decomposition and ensure controlled comparability across baselines, all experiments used a single institution-hosted LLM (`korolev-k5`) via a standard OpenAI-compatible API; because the pipeline is model-agnostic, benchmarking additional LLM families and heterogeneous pairs ($M_"gen" != M_"ver"$) is left for future work.

= Conclusion

This paper introduced IDEF0 Studio, an environment that uses formal IDEF0 diagrams to guide multi-module Python synthesis with LLMs. Combining a nine-rule static linter, bottom-up traversal, embedded Pyodide AST validation, a stateless Verifier Agent with a bounded repair loop, and an isolated Pyodide execution sandbox gives engineers transparent architectural control. Across 16 models (55 diagrams, 158 blocks), the pipeline achieved 100.0% `ast.parse` validity, 91.1% overall verification, and 99.1% verification on 11 fully annotated models; on five software systems, it outperformed monolithic Zero-Shot and Chain-of-Thought (93.2% vs. 76.7% and 84.9%, and 100.0% on the 32-block system), and in a control-compliance test detected and repaired both sorting-algorithm substitutions in one iteration per block. Future work includes automated unit-test generation and Execution Accuracy evaluation inside Pyodide, cross-model heterogeneous verification, and support for additional target languages.
