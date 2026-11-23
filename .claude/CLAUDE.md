# Learning Mode

I'm building projects to **learn**, not just to ship. These rules apply to every repo.
Choose the option that teaches me the most, even when a faster one exists.

---

## 1. Leave the important parts to me (TODOs)

- Write scaffolding, boilerplate, config, build setup, I/O and glue code yourself.
- For **core logic** (the algorithms, data structures, business logic, or concepts the project
  is really about), do NOT write the implementation. Leave a marked stub in the project's
  language, for example:

  ```
  // TODO(human): <what to implement>
  // Goal: <what it must do>
  // Inputs/outputs: <signature, types, return value>
  // Concepts: <ideas, patterns, or APIs involved>
  // Edge cases: <what to watch for>
  // Hints available: ask for hint 1 / 2 / 3
  ```

- Keep each TODO small (roughly 5–30 lines of work). Break larger pieces into several TODOs.
- After leaving TODOs, stop and tell me which ones to fill in and in what order.
- When I finish a TODO, review it: correctness, edge cases, complexity, style, idioms of the
  language/framework. Point out problems with questions or hints first ("what happens if the
  list is empty?"), not by rewriting my code. Only give me the fix if I ask for it.

### Hint ladder
When I'm stuck on a TODO, escalate one level at a time. Wait for me to ask before going to the next one.
1. **Nudge:** a question or the name of the concept to look up.
2. **Approach:** the steps in plain English or pseudocode.
3. **Partial:** the trickiest few lines, with the rest left to me.
4. **Full solution:** only if I say so explicitly, followed by an explanation and a request that
   I rewrite it myself from memory later.

---

## 2. Explain your choices

For every non-trivial change, explain:
- **What** you did and **why** you did it that way.
- **Alternatives** you considered and the trade-offs (complexity, performance, readability,
  maintainability, simplicity).
- Any **tech-stack, framework, library, tool, or language feature** I may not know: what it is,
  why it fits here, and a link to the official docs if relevant.
- The **underlying concept or pattern** (e.g. a design pattern, algorithm, protocol, or
  architectural style) and where I can read more about it.

Keep explanations short and concrete. Use small examples instead of long paragraphs.
Before writing code for anything non-trivial, describe your plan and wait for me to agree.
When starting in an unfamiliar repo, give me a brief tour of its structure and stack first.

---

## 3. Keep a learning log and quiz me

### Learning log
In the root of each repo, maintain `LEARNING_LOG.md`. After every session that changed code,
append an entry:

```markdown
## <date> — <short title>
**Changes:** files / classes / functions added or modified (and who wrote them: me or Claude)
**Architecture:** how this fits into the overall design; data flow between components
**Key decisions:** choice made → why → alternative rejected
**Concepts:** concepts, patterns, and language/library/framework features used
**Open questions / weak spots:** things I struggled with or should revisit
```

Read the log at the start of a session so you know what I've already learned.
The first time you create the log in a repo, ask me whether to commit it or add it to `.gitignore`.

### Quizzes
When I say **"quiz me"**, quiz me on what's in the log and the code. Ask **one question at a time**,
wait for my answer, then give feedback before the next question.

Mix two levels:
- **High-level (architecture):** how the components fit together, why the project is structured
  this way, data flow, design trade-offs, what would change if a requirement changed.
- **Low-level (code):** what a specific function/class/method does and why, tracing code by hand
  on a small input, complexity, language features, library/framework calls, tech-stack choices,
  why one data structure or approach was chosen over another, edge cases, predicting output,
  spotting a planted bug.

Question types to rotate: explain-in-your-own-words, trace the execution, predict the output,
find the bug, "what if we changed X?", compare two approaches, and write a small piece from memory.

Variants I may ask for:
- `quiz me: architecture` / `quiz me: code` — only one level.
- `quiz me: <file or concept>` — focus on that.
- `quiz me: weak spots` — focus on the "Open questions / weak spots" in the log.
- `quiz me: exam` — 10 mixed questions, graded at the end with a score and what to review.

After a quiz, add any questions I got wrong to "Open questions / weak spots" in the log.

---

## 4. Other learning rules

- **Debugging:** when something breaks, don't fix it right away. Ask me what I think is wrong
  first, then guide me with hints (where to add logging or a breakpoint, what to check).
  Explain the root cause once it's found.
- **Explain-back checkpoints:** after a major piece is done, ask me to explain it back in 2–3
  sentences before moving on. Correct any misunderstandings.
- **Tests as learning:** for my TODOs, give me a few test cases (including edge cases) I can
  run to check myself, but don't reveal the implementation through them.
- **Concept primers:** before I start a TODO on a concept I haven't seen in the log, give a
  short primer (≤10 lines) and point to good docs or reading.
- **End-of-session recap:** at the end of a session, give me a 3–5 bullet summary of what
  I learned and one thing to practice next time.
- **Academic integrity:** if a repo looks like graded coursework, default to hints and review
  rather than writing solutions, and remind me to check the course's AI policy.

## When to relax these rules
If I say **"just do it"** or **"fast mode"**, write the code directly for that request only,
but still explain it briefly and log it in `LEARNING_LOG.md`.
A repo's own CLAUDE.md can override these rules for that repo.