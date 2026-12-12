# Using time in the 0.7 draft

A time value carries its unit. The clock starts at `0ms` and measures elapsed time since the simulation started. Read it inside an operation or case. Store the result in a `duration` to measure an interval later.

```swaml
package ClockExample {
  import Swaml::Time;

  component sensor {
    attribute elapsed: duration = 0ms;
    operation sample() {
      var startedAt: duration = now();
      wait 10ms;
      elapsed = now() - startedAt;
      assert now() >= 10ms;
      assert elapsed == 10000us;
    }
    schedule { on start sample(); }
  }
}
```

## Updating 0.6 source

| Previous source | 0.7 draft |
|---|---|
| `attribute last: uint = 0;` used for a clock reading | `attribute last: duration = 0ms;` |
| `now() >= 10000000` | `now() >= 10ms` |
| `wait (count);` where count is in nanoseconds | `wait (count * 1ns);` |
| `redefines const attribute periodNs: uint = 10ms;` | `redefines const attribute period: duration = 10ms;` |
| `redefines const attribute responseNs: uint = 2ms;` | `redefines const attribute responseBound: duration = 2ms;` |

Use explicit units for time, even at zero. Counts, indexes and priorities remain integers. A name previously written `duration` must be quoted as `'duration'`. The view importer does not rewrite these values. The simulation and diagram data formats keep their nanosecond fields.

On a task, `period` sets the allowed grid of periodic releases. The software schedule creates the releases. A positive `responseBound` must fit every explicit deadline and adds no simulation time. See the [task placement rules](spec/04-systems-and-conformance.md#41-deployment) for the full constraints.
