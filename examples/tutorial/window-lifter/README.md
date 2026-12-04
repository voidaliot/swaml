# Window-lifter ECU tutorial

A car window-lifter electronic control unit, built up in seven steps. The switch panel sends commands over LIN, the ECU drives the window motor, tracks the glass with a Hall sensor and reverses when the motor current shows a trapped hand. Position counts run from 0 (closed) to 400 (fully open); the glass moves 4 counts every 10 ms.

[window-lifter.swaml](window-lifter.swaml) is the finished model. The [steps](steps/) folder holds the same model as it grows: each step is a complete model that validates on its own and adds to the step before it.

| Step | Adds |
| --- | --- |
| [1. Ports](steps/step1-ports.swaml) | The value types `Command` and `Direction` and the port definitions: typed contracts, where `provides` marks what a side sends. |
| [2. Components](steps/step2-components.swaml) | The component definitions with their ports and attributes; the ECU is composed of an input handler, a position tracker, anti-pinch detection, a controller and a motor driver, wired to its boundary ports. |
| [3. Connections](steps/step3-connections.swaml) | The occurrences of the package (switch panel, passenger, ECU, window, body controller), the named LIN, motor, sensor, shunt and CAN connections between them, and the passenger's hand at the window. |
| [4. Behaviour](steps/step4-behaviour.swaml) | Operations that compute and send; the controller becomes a periodic state machine with manual, one-touch and pinch-reverse states and reports the window status to CAN every 100 ms. |
| [5. Timing](steps/step5-timing.swaml) | A deadline for every schedule entry, and execution time modelled with `wait`. |
| [6. Requirements](steps/step6-requirements.swaml) | Three requirements, two use cases and three tests; requirements are satisfied by designs and verified by tests, and actors are associated with the cases they take part in. |
| [7. Views](steps/step7-views.swaml) | Deployment of the ECU on a door module, and seven named views: General, Interconnect, Flow, Sequence, Case, Timing and Grid. Apart from its opening comment this is the finished model. |

## Validate and test

After `npm ci` and `npm run build` in the repository root:

```sh
node out/src/cli/main.js examples/tutorial/window-lifter/window-lifter.swaml
node out/src/cli/main.js test examples/tutorial/window-lifter/window-lifter.swaml
```

The test command runs the two use cases and three tests in the reference simulator; all five pass. Steps 6 and 7 run the same five cases; steps 1 to 5 have none yet. Validate one file at a time: every step declares the package `WindowLifter`, so two steps given together report a duplicate package. For the same reason this folder's [.swamlignore](.swamlignore) leaves `steps/` out of the project when you open the folder in an editor: the project uses `window-lifter.swaml`, and a step file you open is checked on its own. The repository's root [.swamlignore](../../../.swamlignore) lists the whole tutorial folder, so a clone opened as one workspace leaves the tutorial out of the examples project.

The example gate (`npm run check`) validates each file on its own and runs the cases of steps 6, 7 and the finished model; the expected results are in [../../simulation/cases.json](../../simulation/cases.json). A reference run is bounded, deterministic evidence in logical time, not proof of target scheduling or timing.

A step-by-step walk through the model is at [aliot.dev/swaml/language-tutorial](https://aliot.dev/swaml/language-tutorial).
