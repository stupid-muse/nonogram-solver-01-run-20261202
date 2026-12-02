[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/c/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/stupid-muse/nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/c/nonogram-solver-01-run-20261202/leaderboard)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/stupid-muse/nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/c/nonogram-solver-01-run-20261202)

# nonogram-solver

A nonogram (paint-by-numbers) solver written for the [make.fun bounty "Build the best nonogram solver, 2 December 2026"](https://make.fun/c/nonogram-solver-01-run-20261202) ($150 pot, 50 paid places).

One program (`main.ts`, plain JavaScript run by Node 22 with type stripping)
answers a set of 10 nonogram instances in a single run: it reads
`/input/<id>/puzzle.txt` per instance and writes `/output/<id>/solution.txt`
(`#` filled, `.` empty, one line per row).

## How it solves

- **Exact line solving** — forward/backward dynamic programming over each
  row's and column's block clues, iterated to a fixed point; every cell all
  placements agree on is forced.
- **Full single-cell probing** — every unknown cell is tried both ways with
  propagation; a value that contradicts is ruled out, and cells both trials
  agree on are set. Repeats until a pass moves nothing (with a gain-based
  early stop on puzzles where probing finds nothing).
- **Line-placement probing** — the most-constrained line's every placement is
  tried with full propagation; contradicting placements are dropped, cells
  all surviving placements agree on are harvested, and the search branches
  over the surviving placements, most-majority-agreeing first.
- **Depth-first search** with the above propagation at every node, falling
  back to single-cell branching when no line fits under the placement cap.

Work is budgeted in line solves, never the wall clock, so two executions
write the same bytes. An unsolved instance still gets a valid-format answer
(unknown cells written as `.`).

## Practice-set score

On the kit's practice set the entry solves 6 of 10 instances (all of the
15–50-a-side puzzles), scoring 600,000 against the house baseline
line-guess 1.0.0's 200,000. The four 60–70-a-side puzzles are the hard core:
line solving and probing barely move them, so they are answered from the
best partial grid the search reached.

Verified with the kit's own grader (`node cli/makefun.mjs grade-local --kit .
--bot entry --driver process`): score 600,000, all 10 instances answered in
format (`passed: 1`), two executions ~12 s each of the 60 s wall budget
(slowest ~20%), byte-for-byte reproducible, entry size ~28 KB.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
