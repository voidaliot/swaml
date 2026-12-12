# swa.ml standard library

The language loads all eight packages automatically. Import the package you need or use a qualified name. You can open a built-in definition with an editor’s **Go to Definition** command. Put your own instances and specializations in a model file.

## Find a definition

| Package | What you can model | Source |
|---|---|---|
| `Swaml::Os` | Processor cores, operating system tasks and task kinds | [Core and Task](runtime.swaml#L19) |
| `Swaml::Platform` | Deployment nodes, platforms, partitions and processes | [Node and Process](foundation.swaml#L11) |
| `Swaml::Qos` | Delivery, ordering, capacity and overflow policies | [Policies](foundation.swaml#L1) |
| `Swaml::Calls` | Reasons a remote operation call can fail | [CallFailure](foundation.swaml#L17) |
| `Swaml::Math` | Real arithmetic, rounding, string length and concatenation | [Math](foundation.swaml#L18) |
| `Swaml::Numeric` | Integer bounds, clamping and square roots | [Numeric](runtime.swaml#L1) |
| `Swaml::Text` | Formatting integers, real values and booleans | [Text](runtime.swaml#L9) |
| `Swaml::Time` | Reading elapsed simulation time as a `duration` | [now](runtime.swaml#L15) |

## Model a task

The software schedule releases `sample()` every 10 ms. The platform supplies an operating system task called `sampling`. The deployment tells the scheduler to run that operation on that task.

```swaml
package SensorExample {
  import Swaml::Platform;
  import Swaml::Os;

  component sensor {
    attribute count: int = 0;
    operation sample() { count = count + 1; }
    schedule { on every 10ms sample() deadline 3ms; }
  }

  component board: Node {
    component cpu: Core {
      component sampling: Task {
        redefines const attribute priority: uint = 5;
        redefines const attribute period: duration = 10ms;
        redefines const attribute preemptive: bool = false;
        redefines const attribute responseBound: duration = 2ms;
      }
    }
  }

  deployment OnBoard of sensor on board {
    deploy sample on cpu.sampling;
  }
}
```

In a reference run through 11 ms, the first release at 10 ms names `board.cpu.sampling`. The value of `sensor.count` becomes 1. Changing the deadline to 1 ms reports SW2009 because the configured 2 ms response bound exceeds it.

### Choose the task kind

- **Basic** runs work that does not suspend. This is the default.
- **Extended** supports work that can suspend, including a wait or a suspending call. Set `kind` to `TaskKind.extended`.
- **Interrupt service routine** handles receive entries and their permitted successors. Set `kind` to `TaskKind.isr`. Leave `period` at zero and `preemptive` true.

### Read the scheduling fields

| Field | Default | Effect |
|---|---|---|
| `priority` | `0` | Higher values run first. Each task on a core needs a different priority. |
| `preemptive` | `true` | A higher-priority ordinary task may interrupt this task between statements. With `false`, a higher-priority ISR can still interrupt. The component lock still applies. |
| `period` | `0ms` | Zero imposes no periodic grid. A 10 ms grid admits periods of 10 or 20 ms, for example. It does not create an extra release. |
| `responseBound` | `0ms` | Zero means no bound. A positive bound must fit every explicit deadline on the task. This check adds no simulated delay. |

The nearest enclosing `Core` groups tasks. Tasks outside an explicit core share an implicit core on their platform. To see operation placement, periodic tasks and an ISR together, open the [door deployment](../examples/52-door-deployment.swaml#L136). See the [placement rules](../docs/spec/04-systems-and-conformance.md) and [execution contract](../docs/spec/06-execution-contract.md).

## Why an editor can show an older number

The 0.6 reference names the sources `swaml-2.0.swaml` and `swaml-3.0.swaml`. The 0.7 draft uses `foundation.swaml` and `runtime.swaml` and introduces [typed time values](../docs/MIGRATION_0_7.md). The build embeds them as two read-only documents. Their stable identifiers are `builtin:/swaml-2.0.swaml` and `builtin:/swaml-3.0.swaml`, respectively. Those identifiers keep source locations and recorded traces reproducible. Both documents are part of the current language.
