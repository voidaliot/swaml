# ADR 0033: A case expects a message between parts of its subject

Status: accepted for the edition 0.5, 11 December 2026, for release 0.5.0. Issue [#88](https://github.com/voidaliot/swaml/issues/88). The owner wrote on 1 December 2026: "a case should be able to model certain scenarios for how the component parts interact. so it should be able to send a message from one operation to the other but that operation must exist and the message must exist in a port, or otherwise it should be created." The design points #88 listed were decided here on 11 December 2026, when the owner asked for the work to be done without being available for review; the release approval of 0.5.0 approved them on 11 December 2026 and changed the order rule (decision 5). The normative rules are chapters [3.7](../spec/03-behavior.md) (EXP-G01, EXP-S01 to EXP-S04), [6.7](../spec/06-execution-contract.md) (EXP-R01 to EXP-R04, EXP-T01, EXP-M01) and [4.4](../spec/04-systems-and-conformance.md) (EXP-D01 to EXP-D09).

## Context

A case script is the environment of its subject (chapter 3.7): it sends at the ports of associated interface-only occurrences, calls operations of its subject and, in a test, reads private state. What a part sends is written in that part's operations, and "cases do not create channels or inject events at a destination". So a case could not say "during this case, `antiPinch` sends `alive` to `wdgM`". Issue #88 worked three examples on the showcase models: only the one where the message already existed and was sent by an operation the case ran could be written; the other two needed either a helper that communicates (SW2006) or a design change in five components that the case still did not run.

The owner's words ask for the case to *send* a message from one operation to another. A case that injects a message between two parts would be the destination injection that chapter 2.1 forbids since 2.1: the receiver would act on a message no operation sent, and a passing case would prove a design that does not exist. This ADR therefore reads the owner's "send" as "the case states that the message is sent", which the run checks; that reading is open for the owner, who may still want a case that drives a message itself (it would need its own ADR, since it reverses chapter 2.1's rule). ADR 0019 removed the declarative steps of 2.0 for the same reason: they described exchanges no occurrence performed. What the owner's scenario needs is a statement that names the message the parts must exchange, with its sender and receiver, that the run checks, and that an editor can draw before, and while, the operations that send it are written.

## Decision

1. **`expect` (EXP-G01, EXP-S01).** A statement of a use case or test script:

   ```text
   expect door.antiPinch.wd.alive(true) from check to door.wdgM within 20ms;
   ```

   `door.antiPinch.wd.alive` is the sender occurrence, its port and the member; the values in parentheses, `from` with an operation of the sender, and `within` with a duration are optional; `to` names the receiver. `expect`, `from` and `within` are contextual words, so a 0.4 name `expect`, `from` or `within` stays a name.
2. **Between parts of the subject (EXP-S02, EXP-S03).** The sender and the receiver are the case's subject or occurrences inside it, part family members by a literal index, port family elements by a literal index (ADR 0032). The member is one the sender's port sends: a provided event or attribute, or a required operation, whose request is the message. The receiver is an occurrence, or one of its ports, that a route of the member from the sender's port reaches after forwarding. Messages that cross the subject's boundary keep the forms they have: the script sends them as an actor, or waits for them with `on receive`.
3. **The member, the route and the operation must exist (EXP-D03 to EXP-D06, SW2030).** Each missing piece is one SW2030 at its place whose data names what is missing and where it would go, so an editor offers to create it in the same edit, as the owner asked. A `from` operation that neither sends the member nor calls an operation that does is the warning SW2031 (EXP-D07): the case can be written before the send, and then fails until the send exists.
4. **Checked against what the run sends (EXP-R01).** An expectation is met by a message the run offers (the `offer` observation): its source port is the sender's port, its member the member, its target port a port of the receiver, its values equal the expected values evaluated when the statement starts, and, with `from`, it was sent while that operation ran: in an activation released for it, in a call of it from the script, or in what it calls. The message is matched where it is sent, not where it is consumed: whether the receiver takes it is the receiver's behaviour, which an `assert` or a later expectation can check. The expectation never sends, injects or changes a message.
5. **In the order written (EXP-R02).** Expectations of a script match messages in the order they are written, as a sequence diagram reads from top to bottom: each is met by the first matching message sent after the message the previous expectation matched, the first by one sent since the run began. A message already sent meets the statement at once.
6. **`within` waits, a plain `expect` does not (EXP-R03).** `within D` waits until a matching message is sent or D has passed since the statement started. Without `within`, the matching message must already have been sent. Either way the statement decides: the case never ends inconclusive on an expectation.
7. **A missed expectation fails the case (EXP-R04, EXP-T01).** The case fails with reason `Expectation` at the statement, with a message that names the expectation and the nearest message that was sent instead (the same sender, member and receiver with other values or from another operation), or that none was. Every expectation records an `expect` observation, `met` with the matched message and its offer time, or `missed`; an `expect` with `within` that waits records `expectWait` when it starts waiting, as a receive records `receiveWait`.
8. **In a sequence diagram (EXP-M01).** An expectation is a statement with its own identity, so the Sequence view draws it as an expected message from the sender's lifeline (on the activation of the `from` operation when there is one) to the receiver's, in script order, whether or not an operation sends it yet. With a run, the overlay marks it met or missed from the `expect` observation; a met arrow is drawn at the matched message's offer time (`offeredNs`), not at the time the statement ran.

## What #88 left to decide

| Point | Decision | Reason |
| --- | --- | --- |
| A statement for an expected message: who, to whom, which member, values, by when | `expect sender.port.member(values) to receiver within D;` | One line per arrow of the diagram, with the parts a reader looks for in the order an arrow is read |
| Whether it may name the sending operation | Yes, optional `from op`; "while op runs" includes what op calls | The owner's scenario is a message "from one operation to the other"; a sequence diagram draws the arrow from that operation's activation, which spans the calls it makes |
| The receiving operation | Not named | The receiver's owner of the member is unique (chapter 2.1), so the port names it; the diagram draws the arrow to that owner |
| What a failed expectation reports | Reason `Expectation`, the expectation, the nearest message sent instead or none, the statement, the time; an `expect` observation | A reader fixes the design from the near miss: wrong value, wrong operation or no send at all |
| How it reads in a sequence diagram before an operation sends it | An expected message at its place in the script, marked met or missed by a run | Drawing the arrow first is the gesture #88 starts from |
| That the member and the route must exist, and what an editor may create | They must (SW2030, with what is missing as data); an editor creates the member, the route or the operation in the same edit. An edit that also adds emitters to other providers of the port definition always shows its preview first (approver condition) | The owner's rule; the dry-run preview already reports what an edit also creates |
| Injecting the message instead | Refused | Destination injection (chapter 2.1, ADR 0019): a case would pass on a design that does not send the message |

## Also decided

- **Matched at the offer.** The offer is the one observation every sent message has, with both ports and the emitting statement, at the instant the sender sends it. Delivery may be later, or never for an owner that discards it, and is the receiver's behaviour.
- **Strict order rather than any order.** A set of unordered expectations would need a second form; a script that needs two independent messages writes them in the order they happen, or waits and expects each after the other. Strict order also gives every expectation one message, so one message never meets two expectations.
- **No values bound from the message.** An expectation checks; it does not receive. A test reads the effect of a value with `assert`.
- **Only messages inside the subject.** #88 asks for messages between parts of the subject. Allowing associated occurrences or actors as an end can be added later without breaking a source.

## What changes for 0.4 sources

None. `expect` and `within` were names, and stay names; a statement beginning `expect` followed by a path was a syntax error. No 0.4 trace has an `expect` observation.

## Consequences

The core exports `expectation(n)` from `@swaml/language/semantic`, which resolves an `expect` statement to its sender occurrence, port, member, receiver, routes and `from` operation, so the editor draws and creates what the validator checks. The trace kind `expect` is new; a run without `expect` statements records nothing new.
