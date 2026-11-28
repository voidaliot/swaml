# swa.ml 3.1 release notes

Unreleased draft. swa.ml 3.1 is an additive edition after the [3.0 release](RELEASE_3_0.md): every 3.0 source is a valid 3.1 source with the same meaning, so there is no migration. Standard 3.1, parser and host semantics 3.1, profile `swaml-reference/3.1`, reference implementation 4.1.0. No 3.1 tag, PDF or publication exists yet.

## Parallel

One new contextual word, `parallel`, followed by two or more blocks. Each block is a part that runs at the same time as the others, a flow of its own, which may contain states ([ADR 0027](decisions/0027-parallel.md), chapter [3.6](spec/03-behavior.md#parallel-31), execution rules PAR-R01 to PAR-R08 in [6.5](spec/06-execution-contract.md)).

```text
operation run() {
  selfTest();
  parallel {
    checkCable();
  } {
    checkGrid();
  }
  state charging {
    on receive plug.removed() to ready;
    parallel {
      state ramping { after 2ms exit; }
      state full { on receive meter.tick() { addEnergy(); } }
    } {
      state watching { on receive sensor.high(t) { if (t > 80) { stop(); to fault; } } }
    }
  }
}
```

- **In the flow** the parallel forks; the flow goes on after it when every part has ended.
- **In a state's braces**, last, it holds the state's parts. The state forks them once, when it is reached and its arrival look does not leave, and never again while it stays entered: a state looks at its items each time something happens to it, and the parallel is not an item. While its parts run the state waits as their parent; when every part has ended it is left as by `exit;`.
- **A leave ends every part.** A `to S;` out of a part, a leaving line of the state that holds the parts or of a state around it, `return` and a failure end every part at once. `on exit` runs for every state left, innermost first: the leaving part's states, then the other parts in block order, then the states around the parallel; a failure runs none.
- **One message, every part.** A message is presented once to every part, and every state around them, that waits with a line for it, and each of them reacts. A message that nobody names is dropped while every flow waits, as before.
- **Interleaving.** Parts interleave with each other statement by statement in block order, exactly as activations at one instant do in 3.0; the open question of what one step is ([issue #72](https://github.com/voidaliot/swaml/issues/72)) is decided for parts and activations together.
- **Conservative rules.** A local of one part is not visible in another, and a part reads the locals around it but never assigns them; a part never jumps into another part and nothing jumps into a part; a periodic machine, an interrupt region and a case script contain no parallel (PAR-D01 to PAR-D07).

Traces record `fork`, `partEnd` and `join`; the part activations are named after their owner (`a3.1`, `a3.2`), and `machines["c.op"].parts` names each running part's state.

Examples: [58 startup checks](../examples/58-startup-checks.swaml) (fork and join), [59 charging parts](../examples/59-charging-parts.swaml) (parts in a state), [60 shared message](../examples/60-shared-message.swaml) (both parts get the message), [61 seat heater](../examples/61-seat-heater.swaml) (a leave ends every part).

## Compatibility

`parallel` was a basic name in 3.0 and stays one: `parallel = 1;`, `parallel();` and states, operations and attributes named `parallel` keep their meaning. The 91 3.0 sources of the repository (examples and test fixtures) give the same diagnostics, case results and runs under 3.1 as under a 3.0 build, apart from `profile` and `languageVersion`; the 2.2 compatibility gates 1, 2 and B are unchanged. A host pinned to 3.1 refuses `--language-version 3.0` with the hint that every 3.0 source is valid 3.1.
