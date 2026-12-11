# 1. Structure, names and types

Normative chapter of [swa.ml 0.5](../LANGUAGE_SPECIFICATION.md).

## 1.1 Names and documentation

Files contain packages without a version header. Package names may contain several :: segments; packages do not nest. import P; exposes P's top-level declarations and requires that package in the loaded workspace. Qualified references are unambiguous; ambiguous short imports are errors independent of load order. Names are unique in their scope; a package's elements and named package connections share one namespace. No overloads or implicit imports exist. The contextual words associate, by, case, expect, from, in, out, parallel, reversed, state, test, to, use and within (expect, from and within from 0.5, EXP-G01) and the duration units ns, us, ms and s remain legal names outside their syntactic positions. Other literal words in the grammar are reserved. 0.4 dropped times (KWR-G01); 0.5 drops view, kind, name and path with views, and include, recursive and where are no longer reserved (VEW-G01): all seven are ordinary names.

A package is a closed context. It owns definitions, top-level component occurrences, package connections between those occurrences, use cases, tests and the associate, satisfy and verify links that record intent about them. Definitions, requirements and other declarations may be imported; occurrences are never connected, made a case subject or associated across packages.

A name is written as a basic name, an ASCII letter or underscore followed by ASCII letters, digits or underscores, or as a quoted name between single quotes, such as 'Withdraw cash', 'Bestellübersicht' or 'operation'. Inside quotes, `\'` writes a quote and `\\` a backslash; other escapes, line breaks and control characters are invalid. The name is the quoted content: 'Pump' and Pump are the same name, and a quoted reserved word is an ordinary name. A quoted name is not empty, contains no '.', ':', '[' or ']', which delimit paths, and separates words by single spaces without leading or trailing space (SW2001). Tools write a basic name whenever one is legal and quote otherwise. Qualified names and paths combine spellings, as in Shop::'Order Service'.port; a string holding a path, such as the filter value of a saved view (chapter 4.3), contains the unquoted names.

| ID | Rule |
| --- | --- |
| WP2-S01 | **Contextual words.** From 3.0, `view`, `state`, `in` and `out` are contextual: they keep their keyword roles (views, states, parameter directions, `for … in`) and are legal names in every name position: attribute, local, parameter, operation, state, component, port, port member and endpoint, view, enum literal, field, package segment, and both positions of `for (x: T in values)`. From 0.5 `view` is no word at all (VEW-G01). `when`, `initial` and `final`, reserved in 2.2, are no words of 3.0 and later editions and are basic names in every position (`RETIRED_IN_3_0`); `defer` is a basic name in every edition (WP5-S01). |
| WP2-M01 | **Edition-aware spelling.** Name services (`formatName`, `formatQualifiedName` and `formatPath` in `src/language/names.ts`) take the workspace edition. For a 3.0 or later workspace they write a contextual word, and `when`, `initial` and `final`, as a basic name; for a 2.2 or earlier workspace they keep quoting `view`, `state`, `in`, `out`, `when`, `initial` and `final`, which are reserved there. A quoted spelling such as 'state' remains valid and denotes the same name. |
| WP5-S01 | *Rejected.* `defer` is not a word of the language; it is a basic name in every position, as in 2.2. Input that must be kept while a state cannot act on it is remembered in a variable (chapter 3.6). |
| KWR-G01 | **Removed words (0.4).** `record`, `void`, `idempotent`, `publish`, `call` and `interruptible` are no words of 0.4 and later editions and are basic names in every position (`RETIRED_IN_0_4`); `times`, contextual in 3.2, is a basic name too. Name services quote them for a 3.2 or earlier workspace, where they are words. Each 3.2 form that used one is a syntax error in 0.4, reported once at its word with what 0.4 writes and the hint `swaml migrate <file> rewrites it.` (KWR-D01, chapter 4.4; [migration guide](../MIGRATION_0_4.md)): `record T { f = v; }` is written `{ f = v; }` (KWR-S02); `returns void` is left out (an operation without `returns` has no result); `idempotent` is dropped (KWR-S04); `publish p.e(x);` is `send p.e(x);` (KWR-S03); `on call p.m(x)` is `on receive p.m(x)` (KWR-S01); `while (c, 5 times)` is `while (c, 5)`; and `interruptible { … } on receive p.m(x) { … }` is a state whose event line leaves it (chapter 3.6). The language accepts no old spelling as an alias (issue [#80](https://github.com/voidaliot/swaml/issues/80), ADR [0029](../decisions/0029-inline-parts-and-definitions.md)). |

The words keep their keyword roles next to their name uses:

```swaml
package Uplink {
  enum Mode {
    offline, online
  }
  port def Link {
    provides event coverage(in: bool);
  }
  operation def count(in values: bool[3], out out: uint) {
    out = 0;
    for (in: bool in values) {
      out = out + (if (in) 1 else 0);
    }
  }
  component def Session {
    reversed port in: Link;
    attribute state: Mode = Mode.offline;
    attribute view: bool[3] = [false, false, false];
    operation track(covered: bool) {
      state = if (covered) Mode.online else Mode.offline;
      view[0] = covered;
    }
    schedule {
      on receive in.coverage(in) track(in);
    }
  }
}
```

Strings use double quotes and the portable escapes for quote, backslash, newline, carriage return and tab. Ordinary `//` and `/* */` comments are lexical annotations. Each declaration owns at most one formal `/** */` doc, first inside its body or immediately before the semicolon of a leaf. Documentation and comments do not execute.

## 1.2 Components and occurrences

component def declares a reusable type. component name: Type; creates a usage; a package-owned usage is a top-level occurrence and an execution root. An untyped package usage may own inline topology. Child usages require definitions, except an addition, which inherits the definition of the part it adds to (3.2, below). Closure is checked per package over all top-level occurrences and package connections (section 2.3). Definitions may be reusable open libraries; an unused definition is not an execution root.

A component whose effective members, including specialization, have ports but no operations, schedule entries or parts is interface-only. It needs no implementation: the emission and input-owner rules of section 2.1 do not apply to it. In a run it does nothing on its own; only a case script acts through its ports. Actors (external systems) and test stubs are written as interface-only components.

A usage body is an anonymous specialization with explicit whole-member replacement and added members, including typed roots. Single specializes inheritance is acyclic. An inherited member with the same name requires redefines; a nonexistent inherited target is an error. Replacement preserves category, types, operation signature and body category. Child component definitions may specialize the replaced type. Port replacement preserves directed compatibility and optionality. Attributes preserve constness and type. No partial operation-body merge, super dispatch or implicit shadowing exists. Writing an inherited part again without redefines adds to it (3.2, below); it never replaces it.

A literal positive multiplicity [n] on a child creates n separate occurrences. Paths index every array usage with a literal in range, as in wheels[2].svc; a test's inspection path indexes part families the same way (section 3.7, WP1-S06). Connector loops and port arrays do not exist. Composition is finite and acyclic. Definition identity does not identify an occurrence or a store.

### Additive usages (3.2)

A part written again without `redefines`, inside an instance, a part or a specialising definition, adds to the part it inherits: what the addition writes comes on top of everything the part has, and nothing is dropped ([ADR 0028](../decisions/0028-additive-usages.md), the [door self test](../../examples/62-door-self-test.swaml), [combined schedule](../../examples/63-combined-schedule.swaml), [redefined in an addition](../../examples/64-redefined-in-addition.swaml) and [deeper addition](../../examples/65-deeper-addition.swaml) examples). Replacing stays possible, only with `redefines` written out, with the 3.1 meaning.

```text
component def DoorControlUnit {
  component ioIn: IoHwAbInput {
    operation filterGlitch() { }
    schedule { on every 5ms filterGlitch(); }
  }
}
component dcu: DoorControlUnit {
  component ioIn {
    operation selfTest() { filterGlitch(); }
    schedule { on every 100ms selfTest(); }
  }
}
```

`dcu.ioIn` keeps `filterGlitch` and its 5 ms entry and gains `selfTest` and its 100 ms entry. Every addition was an error in 3.1 (`Inherited member ioIn needs redefines.`, or `A child usage requires a component definition.`), so every valid 3.1 source keeps its meaning.

| ID | Rule |
| --- | --- |
| ADD-G01 | **Grammar.** An addition is an ordinary `ComponentUsage` without `redefines`; the only new syntax is an optional `redefines` before a schedule entry (`redefines on every 5ms f();`, `redefines after a b();`, ADD-S04). `redefines` was reserved in 3.1, so no 3.1 source changes its parse. |
| ADD-S01 | **Addition.** A child usage written without `redefines`, in a component definition or usage whose base (its specialized definition, its definition, or for an addition the part it adds to) has a part of that name, is an addition to that part (`additionTarget` in `semantic.ts`; the nearest base that declares the name decides). It is the same occurrence, or the same family of occurrences, as that part: its base is the inherited part, so its effective members are the part's effective members followed by what it writes, and its effective schedule is the part's followed by its own entries (ADD-S04). An addition may stand in an instance, in a part of a definition, in a part redefinition, in a specialising definition (the specialization's part then adds to the base's) and in another addition. Deeper parts are addressed by nesting, `component a { component b { … } }`; there is no dotted path form. A part of a name the base does not have is a new part: with a definition as before, and from 0.4 without one as an inline part (INL-S01). |
| ADD-S02 | **No other type.** An addition names no definition, or repeats exactly the effective definition and multiplicity of the part it adds to (`component ioIn: IoHwAbInput { … }`), which changes nothing. Naming another definition (a subtype included) or another multiplicity without `redefines` is an error (SW2003, ADD-D02); with `redefines` it is the 3.1 part redefinition, which replaces the part and drops what the part wrote. |
| ADD-S03 | **Same name.** A member an addition writes whose name the part already has (an operation, operation usage, attribute, port or connect, wherever in the part's chain it is declared) is an error without `redefines`, never a silent override (SW2003, ADD-D01). With `redefines` it replaces the inherited member under the 3.1 rules (category, signature, type, constness, body category and port compatibility kept). A part the part already has, written without `redefines`, is a nested addition (ADD-S01). The rule is the 3.1 rule for specializations and usages; inside an addition it has the message of ADD-D01. |
| ADD-S05 | **Multiplicity.** An addition to a part family (`component cells { … }` for `cells: Cell[3]`) adds to every element; each element keeps its own store. An addition cannot address one element: an index is not part of a name. |
| ADD-S06 | **Names in an addition.** Inside an addition, names resolve in the addition's effective members, inherited ones included: an added operation calls an inherited one (`selfTest` calls `filterGlitch`), reads and writes inherited attributes and uses inherited ports, and a parameter cannot shadow an inherited attribute (SW2001). An inherited body is typed where it is written; a call in it resolves by name in the occurrence's effective members, so it reaches a redefinition written in the addition, as for every redefinition in 3.1. Inherited schedule entries' arguments and release guards are typed in the addition, as in every effective structure. The container's members are not in scope (no cross-component lookup). |
| ADD-S07 | **What an addition may hold.** Every component member: attributes, ports, operations (with states and `parallel`), operation usages, parts (new parts or nested additions), connects over the combined part's ports and parts, and one schedule block. Every rule of the combined occurrence applies to it as to any occurrence: one input owner per input and an emitter per output (chapter 2.1), the entry rules of an operation with states (one `on start` or one `every` entry, not concurrent, over the combined schedule), Node content (chapter 4.1), duplicates within the written block, and the deployment rules for its paths (an occurrence path or an operation an effective entry releases). |
| ADD-M02 | **Rename.** Renaming a part renames its additions with it, and renaming an addition renames the part it adds to with every addition and redefinition of it; the rename is validated as a whole workspace, as before. |

### Inline parts (0.4)

A part written with a body and no definition inside a component is a new part whose body is its structure, as a package-level occurrence written inline is ([ADR 0029](../decisions/0029-inline-parts-and-definitions.md), issue [#80](https://github.com/voidaliot/swaml/issues/80)). It was an error up to 3.2 (`A child usage requires a component definition.`), so every 3.2 source keeps its meaning.

```text
component def Pair {
  component left {
    port out: Link;
    attribute sent: int = 0;
    operation go() { sent = sent + 1; send out.tick(sent); }
    schedule { on every 5ms go(); }
  }
  component right {
    reversed port input: Link;
    attribute got: int = 0;
    operation take(n: int) { got = n; }
    schedule { on receive input.tick(n) take(n); }
  }
  connect l: Reliable (left.out, right.input);
}
```

Every occurrence of `Pair` has its own `left` and `right`, each with its own store.

| ID | Rule |
| --- | --- |
| INL-S01 | **Inline part.** Inside a component definition, an occurrence, a part or an addition, a child usage written with a body, without `redefines` and without a definition, is a new part when its owner's base has no part of its name (`isInlinePart` in `semantic.ts`), and an addition when it has (ADD-S01). Its body is its structure: each occurrence of its owner has one occurrence of it, with its own store and schedule, and it may hold every component member under the rules of any occurrence (ports, attributes, operations with states and `parallel`, parts, inline or typed, connects and one schedule). Its owner connects its ports as it connects a typed part's. It has no definition: `partDefinition` is undefined, and an addition to it, in a usage or specialization of its owner, adds to it as to any inherited part. No grammar changes. |
| INL-S02 | **No count.** A multiplicity follows only a definition (`component cells: Cell[2];`); a count after an inline part is a syntax error (INL-D02). |
| INL-S03 | **Definition or body.** A component usage needs a definition or a body: `component x;` is an error at package level and inside a component (INL-D03). |
| INL-S04 | **Misspelled addition.** An inline part whose name is close to the name of a part of its owner's base, which the owner does not add to, is valid and gets a warning with the inherited name as quick fix (INL-D01, `misspelledPart`). Close means an edit distance (insert, delete, replace, or swap two neighbouring letters, compared without case) of at most none for a shorter name below four letters, one from four letters and two from eight, or a difference only in case from two letters (`nameDistance`, `misspellingLimit`). A typed new part gets no warning. |
| INL-S05 | **No redefinition of an inline part.** A `redefines component` of an inherited inline part, or of an addition to one, is an error in 0.4, whether it writes a body or a definition (INL-D04): it would replace the whole inherited part, its nested parts, operations and schedule included, which issue #80 left to the owner, so 0.4 refuses it and the owner may allow it later without breaking a source. An addition to an inline part stays valid (ADD-S01). A part redefinition names a definition, as in 3.2: `redefines component x { … }` without one is the same error, with a message that names the inherited part's definition. |

## 1.3 State and lexical values

attribute declares component-owned mutable state; const attribute fixes its value per occurrence. Both are explicitly typed and may be redefined with a different compatible initializer in a usage. Initializers are pure and cannot read mutable state. Requirements own immutable typed attributes regardless of the const spelling.

var declares an activation/block local. in is the default parameter direction and is immutable; out parameters are mutable with success-only copy-back. Live names cannot shadow another live local, parameter or attribute. A nested operation sees its own parameters, its nested operations and the owning component's attributes, never enclosing parameters or locals. Local data access never traverses child components or ports, except a sampled read `p.m` of an owned port (chapter 2.6, WP6-S01).

| ID | Rule |
| --- | --- |
| WP1-S01 | Places (section 3.3) are rooted in locals, `out` parameters and non-const attributes only; a place never selects a child component or a port. |

## 1.4 Value domains

bool, byte (0–255), uint (0–9007199254740991), int (−9007199254740991 through 9007199254740991), finite real and string are primitive domains. An operation without `returns` has no result; its completion has no value (void in the semantics, which 0.4 no longer names in source). Records and enums are nominal by qualified declaration identity. A datatype declares every field explicitly; a value in braces, `{ f = v; }`, supplies each field once, with no extra fields, and takes its data type from its place (KWR-S02). Enum literals use Type.literal; a live value named Type takes precedence, so a qualified enum reference avoids ambiguity.

Fixed arrays have positive safe extents, copied elements and invariant element type/extent. Array literals are checked elementwise against their destination type. Index expressions are integral; literal out-of-range indexes fail statically and dynamic bounds fail at runtime.

| ID | Rule |
| --- | --- |
| WP1-S02 | **Selectors.** After a first `[index]`, a value reference or assignment target continues with any sequence of `.field` and `[index]` selectors. `.f` selects a field of a record type and `[i]` indexes a fixed array with an integral index; the result type is the field or element type. Index expressions evaluate left to right. A read takes its root first, then applies each selector in turn (WP1-R04); a place reads its root after its right side (WP1-R01). A read yields a copy. Reference values remain absent. |
| WP1-S03 | **Static index range.** A literal index outside the extent of the indexed array type is a static error, at every selector position. |
| KWR-S02 | **Values in braces (0.4).** A value in braces `{ f = v; … }` has the data type its place expects: the declared type of an attribute, variable or field it initializes or is assigned to, of the parameter it is passed to (operation call, schedule entry, `send`), of the result it is returned as, the element type where an array of a data type is expected (array literal, `for … in`), the type of the other side of `==` or `!=`, and the type expected of the whole for each branch of a conditional and for the fallback of `try`. Fields are checked against that data type: each field exactly once (`Missing field {f}.`, `Unknown field {f}.`), each value assignable to its field type with scalar widening, as for `record T { … }` in 3.2. A place that expects no data type, such as an arithmetic operand, a call of an untyped helper, both sides of one comparison or a statement of its own, is SW2002 (KWR-D02, which names the place's type when it has one). The type of a value in braces is recorded for runs, rename, definition and completion (`recordTypes` in `semantic.ts`), so a field rename reaches the fields written in braces. A statement never starts with a value in braces: braces alone are no block (SW2006). |

Both are SW2002 (WP1-D04). A place such as `statuses[index].confirmed` is assigned in place (section 3.3); a read such as `recent[i].vehicleId` copies one field of one element:

```swaml
package Values {
  datatype DtcStatus {
    confirmed: bool;
    occurrences: uint;
  }
  datatype Alert {
    vehicleId: string;
    open: bool;
  }
  component def Memory {
    attribute statuses: DtcStatus[2] = [{ confirmed = false; occurrences = 0; }, { confirmed = false; occurrences = 0; }];
    attribute recent: Alert[2] = [{ vehicleId = "TRK-101"; open = true; }, { vehicleId = "VAN-7"; open = false; }];
    operation confirm(index: uint) {
      statuses[index].confirmed = true;
      statuses[index].occurrences = statuses[index].occurrences + 1;
    }
    operation findOpen(vehicle: string) returns int {
      for (var i: int = 0; i < 2; i = i + 1) {
        if (recent[i].vehicleId == vehicle and recent[i].open) {
          return i;
        }
      }
      return -1;
    }
  }
}
```

Scalar widening is byte to uint to int to real. Known integral literals may initialize smaller integral domains if in range. General computed integral assignments are range-checked by the backend where permitted by the type rule; real never implicitly narrows. Integral arithmetic yields int; slash or a real operand yields real. Integer operations are exact within the safe domain and overflow fails. Division/remainder by zero and non-finite reals fail. Equality is recursive and type-compatible; ordering is numeric. Only and/or short-circuit. The grammar defines precedence.

| ID | Rule |
| --- | --- |
| WP2-S02 | **Conditional typing.** `if (c) a else b` requires `c: bool`. Its type is the common type of `a` and `b` under scalar widening (byte → uint → int → real). bool, string, records, enums and arrays must be identical types, so an array branch neither widens its elements nor changes its extent. A void branch is rejected (`Void completion is not an expression value.`). All are SW2002 (WP2-D01). The conditional is not a known literal, so initializing a smaller integral domain from it follows the general computed-assignment rule and is range-checked at run time. The branches are typed on their own, without the destination type: `b = if (c) [1, 2] else [3, 4];` with `b: byte[2]` is rejected (the branches are `int[2]`), and `b = if (c) 300 else b;` with `b: byte` is valid and fails at run time when it selects 300. |
| WP2-S03 | **Conditional precedence.** The conditional is a whole expression (grammar WP2-G01): the right side of an assignment or declaration, an argument, a return value, an assertion, a guard, an index or a parenthesized operand. As an operand it is parenthesized, as in `(if (p) 0 else q) + 1`; an unparenthesized operand is a syntax error. Within it, `else` extends to the end of the expression, so `assert if (p) a else b == 3;` reads `if (p) a else (b == 3)`, and `if (a) 1 else if (b) 2 else 3` chains. Member access needs a value path, so `(if (c) r1 else r2).f` is not a read; index the selection instead, as in `rs[if (c) 0 else 1].f`. |

Only the selected branch is evaluated (WP2-R01). A debounce counter selects values in place of selection helpers:

```swaml
package Debounce {
  operation def clampInt(value: int, low: int, high: int) returns int {
    return if (value < low) low else if (value > high) high else value;
  }
  component def Counter {
    const attribute stepUp: int = 3;
    attribute counter: int = 0;
    operation report(failed: bool) {
      var previous: int = counter;
      counter = if (failed) clampInt((if (previous < 0) 0 else previous) + stepUp, -4, 6) else clampInt((if (previous > 0) 0 else previous) - 1, -4, 6);
    }
  }
}
```

**Durations (3.0).** A duration literal such as `250ms` is an expression value from 3.0: a `uint` number of nanoseconds, so `pulseMs * 1ms` is a computed duration and `const attribute timeoutNs: uint = 5ms;` is an ordinary const attribute. Computed durations are written in parentheses in waits, receive timeouts, state timers, periods and deadlines (chapter 3; the [computed backoff](../../examples/41-computed-backoff.swaml), [lock pulse](../../examples/42-lock-pulse.swaml) and [derived period](../../examples/43-derived-period.swaml) examples).

| ID | Rule |
| --- | --- |
| WP4-S01 | **Duration literals as values.** A duration literal in an expression is a `uint` value in nanoseconds (`1us` is 1000; `5 ms` with layout between value and unit is the same literal). It must be a safe integer number of nanoseconds or it is SW2013 `Duration must be positive safe integer nanoseconds.`; inside an expression `0ms` is the value 0, while every 2.2 position (`wait 5ms`, `or after`, state `after`, `every`, `deadline` and a policy setting) still requires a positive literal. Like an integer literal, a duration literal initializes a smaller integral domain when its value is in range (`var b: byte = 200ns;`). The unit words `ns`, `us`, `ms` and `s` stay contextual names: `ms * 2` reads a name. A computed duration (chapter 3.3, 3.5, 3.6) is an integral expression (`byte`, `uint` or `int`); any other type, `real` included, is SW2002 `A duration must be integral, found {type}.` (WP4-D02). |

## 1.5 Reuse and library boundaries

Package operation definitions use only parameters and nested operations. Their usages inherit the signature; an optional body replaces the whole body. Calls in an inherited component body resolve by name in the concrete occurrence's effective members, with signature preservation checked on redefinition. Call graphs are acyclic. No other component's operation or calculation is a fallback name resolution target.

The versioned source libraries are Swaml::Math, Swaml::Numeric, Swaml::Text, Swaml::Time, Swaml::Calls, Swaml::Qos, Swaml::Platform and Swaml::Os. They are always loaded but imported explicitly. Swaml::Views, which held the view kinds up to 0.4, is gone with views (VEW-G01, chapter 4.3). Math provides abs, min, max, checked floor/round/trunc conversion to int, Unicode scalar length and concat. floor/round/trunc/length are explicitly identified host intrinsics in the reference library; round ties toward positive infinity. Their backend semantics and range failures remain required.

From 3.0, three more packages supply numbers, text and the logical clock. They are new packages rather than additions to Swaml::Math, because a model that imports Swaml::Math next to its own clampInt (the door model's DoorEcu::Types) must stay unambiguous.

| ID | Rule |
| --- | --- |
| WP3-L01 | `Swaml::Numeric` declares `operation def minInt(a: int, b: int) returns int`, `maxInt(a: int, b: int) returns int`, `clampInt(v: int, low: int, high: int) returns int` and `clamp(v: real, low: real, high: real) returns real` with swa.ml source bodies, and `sqrt(v: real) returns real` as a host intrinsic. `clampInt` and `clamp` test `low` first: a value below `low` is `low`, otherwise a value above `high` is `high`. |
| WP3-L02 | `Swaml::Text` declares `intText(v: int) returns string` and `realText(v: real, decimals: uint) returns string` as host intrinsics and `boolText(v: bool) returns string` with a source body (`"true"` or `"false"`). |
| WP3-L03 | `Swaml::Time` declares `now() returns uint` as a host intrinsic. Its effect is *reads state* (chapter 3.1, WP3-S01). |
| WP3-L04 | No operation is added to `Swaml::Math` or `Swaml::Platform`; the 2.2 library source keeps its bytes. **A workspace that declares a package named like a 3.0 library package uses its own; the library package is not available there.** Such a package, declared in any document of the workspace other than a library copy, hides the built-in `Swaml::Numeric`, `Swaml::Text` or `Swaml::Time` of the same name for scope, linking, resolution, validation and runs (the others stay available); its operations are ordinary operations, never intrinsics, and no diagnostic is added, so a 2.2 source that declares such a package keeps its 2.2 meaning. Hiding is workspace-global, as package resolution and duplicate detection are: it applies to every document of the workspace and follows every change, a deleted or renamed declaration included. A workspace with such a package cannot reach the library operations of that name, by import or qualified name. Otherwise a workspace that imports one of the new packages and declares a same-named element follows the ambiguity rule: a reference that two visible declarations share is SW2001 (`Ambiguous name …`), and so is a short call name shared with a 3.0 library operation, reported with the same message and the declarations as related information; a short call name that only user packages share keeps the 2.2 SW2006 `Unknown operation …`. A component's own or nested operation is found first, as before. A qualified name resolves either. Because no 2.2 source can import the new packages, no 2.2 model becomes ambiguous. |
| WP3-M01 | The new packages are part of the versioned library source, `libraries/swaml-3.0.swaml`, loaded as a built-in document next to `libraries/swaml-2.0.swaml` and imported explicitly (a qualified name needs no import). Intrinsic bodies are documentation only, as for the `Swaml::Math` intrinsics; the return-path and package-definition checks exempt them by identity in the built-in document and in a copy of it that differs at most by a leading byte order mark, line ends and whitespace at the end of the file, as they exempt `Swaml::Math`. Only the built-in declarations are evaluated as intrinsics, and an operation usage of one without its own body is that intrinsic. Such a copy of a library document loaded as a workspace source duplicates the built-in packages (SW2001), as a copy of the 2.2 library always did, and hides nothing; a copy with any other change is user source and hides the library packages it declares. A run lists the 3.0 library document among its sources only when a supplied model imports or references one of its visible packages. |
| WP3-R01 | `sqrt` is IEEE-754 correctly rounded. An argument below zero is the runtime failure `Arithmetic`; `-0.0` is not below zero and its root is `0.0`. A real value is always finite (chapter 1.4), so no NaN or infinity reaches or leaves `sqrt`. |
| WP3-R02 | `intText` writes decimal digits, with `-` for negatives and no leading zeros. `realText` rounds the exact binary value of `v` to exactly `decimals` fraction digits, ties away from zero, and writes plain decimal notation with no exponent: `realText(2.5, 0)` is `3` and `realText(-2.5, 0)` is `-3`. A result that rounds to zero has no sign: `realText(-0.0001, 2)` is `0.00`. `decimals` above 15, or `abs(v)` of at least 1e21, is the runtime failure `Bounds`. This is not the tie rule of `Swaml::Math::round`, which rounds ties toward positive infinity. An implementation must not rely on JavaScript `toFixed` alone, which writes `-0.00` and switches to exponent notation from 1e21; the reference implementation computes in integers from the binary64 value. Because the exact binary value is rounded, `realText(1.005, 2)` is `1.00` and `realText(0.125, 2)` is `0.13`. |
| WP3-R03 | `now()` returns the logical time of the evaluating step, in nanoseconds since the run epoch, as `uint`. Every activation reads the live clock: a concurrent activation reads live time, not its dispatch snapshot, which holds attributes only (chapter 3.4). In a handler it is the delivery step, after latency and fault delays; after a wait it is the resumption step; in a case script it is the script's step. Clock overflow remains the `ClockRange` violation. Since WP4 a duration literal is a `uint` value in nanoseconds (WP4-S01), the unit of `now()`, so `now() - lastRxNs >= 100ms` compares like units. |
| WP8-L01 | `Swaml::Os` declares `enum TaskKind { basic, extended, isr }`, `component def Core specializes Node { }` and `component def Task specializes Process` with the const attributes `kind: TaskKind = TaskKind.basic`, `priority: uint = 0`, `preemptive: bool = true`, `periodNs: uint = 0` and `responseNs: uint = 0`, documented as in ADR 0025; from 0.5 the documentation states the preemption rule of chapter 6 (SCH-R02) and that `responseNs` has no runtime effect. It imports `Swaml::Platform`. Only the built-in declarations have this meaning: a workspace that declares its own `Swaml::Os` uses it (WP3-L04), and its `Task` and `Core` are ordinary Nodes. The rules for Cores and Tasks are in [chapter 4.1](04-systems-and-conformance.md#41-deployment). |

`sqrt`, `intText` and `realText` failures are ordinary runtime failures: `try` catches them and a caught one is a `caught` observation (chapter 6). A hazard distance, a reception age and a diagnostic label use all three packages:

```swaml
package LibraryUse {
  import Swaml::Numeric;
  import Swaml::Text;
  import Swaml::Time;
  component def Monitor {
    const attribute timeoutMs: uint = 100;
    attribute lastRxNs: uint = 0;
    attribute distanceM: real = 0.0;
    attribute label: string = "";
    attribute level: int = 0;
    operation onFrame(dx: real, dy: real, raw: int) {
      lastRxNs = now();
      distanceM = sqrt(dx * dx + dy * dy);
      level = clampInt(raw, 0, 10);
      label = "level " + intText(level) + " at " + realText(distanceM, 1) + " m, stale " + boolText(false);
    }
    operation check() {
      if (now() - lastRxNs >= timeoutMs * 1000000) {
        label = "stale for " + realText((now() - lastRxNs) / 1000000.0, 3) + " ms";
      }
    }
    operation guarded(v: real) returns real {
      return try(sqrt(v), 0.0);
    }
  }
}
```

The before-and-after examples are [square root](../../examples/38-square-root.swaml), [logical clock](../../examples/39-logical-clock.swaml) and [number text](../../examples/40-number-text.swaml). Trigonometry and enum conversions are not part of 3.2.
