**WOODGER INC.**

DRAFT ORGANIZATIONAL STANDARD

# FWA 1

**Software testing — Compiled test suites — Requirements for discovery, validation and execution**

**Working Draft 0.1**

| Item | Specification |
| --- | --- |
| Series | FWA |
| Draft date | 2026-12-17 |
| Review status | For technical review |
| Approval status | Not approved |
| Effective date | Not set |
| Language | English |
| Supersedes | No previous edition |
| Reference implementation | [fwa 2.2.0](https://github.com/Woodger-Inc/fwa/tree/2.2.0) |
| Subject of assessment | A compiled test execution system with an identified build and execution configuration |

## Foreword

A build produces three test files. One disappears before execution. A runner
finds the two remaining files, runs both and reports two passes. What evidence
would allow the operator to say that the intended suite passed?

FWA 1 addresses that question at the boundary between a build and a test
engine. It gives implementers and evaluators a way to compare the files that
were expected, the files admitted to execution and the results obtained.
It also addresses the consequences of removing obsolete files and dividing
work among several machines.

This is the first working draft of an organizational standard of Woodger Inc.
It invites technical review. It has no effective date and leaves the public
contracts of released software unchanged. [Annex C](#annex-c) records a
limited assessment of the reference implementation and identifies a separate
development revision for two additional capabilities.

## Contents

| Clause | Subject |
| --- | --- |
| [1](#1-scope) | Scope |
| [2](#2-normative-references) | Normative references |
| [3](#3-terms-and-definitions) | Terms and definitions |
| [4](#4-assessment-model) | Assessment model |
| [5](#5-source-and-compiled-test-correspondence) | Source and compiled test correspondence |
| [6](#6-deterministic-test-discovery-and-selection) | Deterministic test discovery and selection |
| [7](#7-completeness-and-freshness-verification) | Completeness and freshness verification |
| [8](#8-safe-removal-of-obsolete-test-artifacts) | Safe removal of obsolete test artifacts |
| [9](#9-execution-planning-and-isolation) | Execution planning and isolation |
| [10](#10-distributed-execution-and-sharding) | Distributed execution and sharding |
| [11](#11-result-reporting-and-failure-semantics) | Result reporting and failure semantics |
| [12](#12-conformance-assessment) | Conformance assessment |
| [Annex A](#annex-a) | Verification procedures (proposed normative) |
| [Annex B](#annex-b) | Reference test cases (informative) |
| [Annex C](#annex-c) | Reference implementation assessment (informative) |
| [Bibliography](#bibliography) | Supporting publications |

## 1 Scope

### 1.1 Subject matter

This document specifies how a system selects compiled test artifacts,
establishes their eligibility for execution, authorizes changes to build
output and communicates the outcome of a run. It applies to command-line
tools, libraries and automated workflows. Several cooperating components
can perform these functions.

### 1.2 Limits of application

The unit of selection is a compiled artifact. An artifact can register
several test cases or none. Completeness of the artifact set alone gives
no assurance about the cases registered at run time, source coverage,
compiler correctness or the adequacy of assertions.

The document prescribes no programming language, naming convention, build
tool or test engine. The examples use a file system. Equivalent repositories
of artifacts can supply the same observations.

### 1.3 Status of provisions

Clauses 1–12 and [Annex A](#annex-a) form the proposed basis for assessment.
“Shall” expresses a requirement, “shall not” a prohibition and “may” a
permission. The numbered provisions govern the interpretation of the
procedures. Figures, [Annex B](#annex-b), [Annex C](#annex-c) and the
[Bibliography](#bibliography) are informative.

## 2 Normative references

The following dated reference applies only to the optional report format
in [11.2.2](#clause-11-2-2).

- [Common Test Report Format (CTRF) 0.3.0](https://github.com/ctrf-io/ctrf/blob/v0.3.0/spec/ctrf.md),
  working draft of 2026-11-21. Sections 4.1–4.5 and 4.8 govern encoding,
  structure and time units. Sections 5–9 and 13 govern document fields,
  results, counts, cases and global errors. Appendix A supplies the JSON
  Schema for validation.

## 3 Terms and definitions

### 3.1 Source test

An input from which the build is intended to produce a test artifact.

### 3.2 Test artifact

A build output that the system can submit to a test engine as one unit.
Its **identifier** distinguishes it within a build, for example by a path
relative to an output root. An expected artifact can have an identifier
before the corresponding file exists.

### 3.3 Correspondence rule

A rule that associates an artifact identifier with its source inputs.
A directory mapping, a build manifest or a combination of both can supply
the association.

### 3.4 Expected inventory

The set of artifact identifiers required by the declared build inputs
and correspondence rule. It can be established even when outputs are
absent. Its scope can be narrower than the set of files in a source tree.

### 3.5 Discovered inventory

The set of identifiers of test artifacts present in the declared output
locations at inspection time.

### 3.6 Selection

The ordered sequence of distinct identifiers remaining after the applicable
inclusion and exclusion rules. A **shard** is the part of that sequence
assigned to one worker. For an individual worker, the **local selection**
is its shard. For an undivided run, it is the entire selection.

### 3.7 Orphan, missing output and outdated output

An **orphan** is a present artifact for which the correspondence rule
finds no source. A **missing output** is an expected identifier with no
present artifact. An **outdated output** is a present artifact that has a
source and fails the declared freshness check. An inspection error leaves
the affected classification unresolved.

### 3.8 Admission and execution plan

**Admission** is the decision to permit execution after preparation.
The **execution plan** is the ordered sequence of artifacts admitted for
one invocation. It may exist only for the duration of the invocation.

### 3.9 Test case and run outcome

A **test case** is an individual test recognized by the engine. A **run
outcome** is the disposition of an invocation, including failures outside
individual cases. A **logical run** covers all workers assigned to the
same selection for the same build.

## 4 Assessment model

### 4.1 Subject and claims

<a name="clause-4-1-1"></a>

**4.1.1** The supplier shall identify the system revision, build, source and
output locations, engine and runtime, configuration, correspondence and
selection rules, ordering and freshness method under assessment. For a
system of several components the supplier shall identify which component
performs each operation.

<a name="clause-4-1-2"></a>

**4.1.2** The supplier shall identify the capabilities enabled in the
assessed configuration and the evidence available for each claim.
[Table 1](#table-1) determines the additional provisions that apply.
A claim covering several configurations includes each of them.

<a name="table-1"></a>

*Table 1 — Applicability of conditional requirements*

| Condition | Additional obligations |
| --- | --- |
| Preview is requested | Show the effects of preparation without applying them under [6.2.2](#clause-6-2-2). |
| Completeness is claimed | Derive an expected inventory and check it under [7.2](#72-expected-outputs). |
| Content identity is claimed | Verify the claimed inputs under [7.1.2](#clause-7-1-2). |
| Removal is enabled | Enforce the restrictions in [Clause 8](#8-safe-removal-of-obsolete-test-artifacts). |
| A plan is retained across calls | Identify responsibility for intervening changes under [9.1.3](#clause-9-1-3). |
| Work is partitioned | Apply [Clause 10](#10-distributed-execution-and-sharding) to workers and, where present, the coordinator. |
| Structured results or build traceability are claimed | Apply the corresponding provisions of [11.2](#112-structured-results). |

The other provisions apply whenever the stated conditions arise. In
particular, the prohibition on unauthorized removal applies to every
configuration.

### 4.2 Conditions of assessment

<a name="clause-4-2-1"></a>

**4.2.1** The operator shall keep the build inputs, supplied configuration
and output inventory stable during preparation and execution, apart from
authorized removal. A system that permits concurrent changes shall isolate
the assessed inputs or detect a conflicting change and withhold success.

<a name="clause-4-2-2"></a>

**4.2.2** If a required location, configuration value or inventory cannot
be read or resolved, the system shall identify the failed operation and
refuse preparation before removing artifacts or loading tests. An
inaccessible source shall not be classified as an absent source.

## 5 Source and compiled test correspondence

### 5.1 Identification

<a name="clause-5-1-1"></a>

**5.1.1** For each present artifact in the local selection, the system
shall determine the source association using the declared correspondence
rule. The rule shall distinguish paths in different directories even when
their final names coincide.

<a name="clause-5-1-2"></a>

**5.1.2** The system shall exclude the output itself from the evidence
that a source exists, including an alias for the same file. Where a separate
source cannot be established, the system shall classify the artifact as an
orphan or report the unresolved association.

[Figure 1](#figure-1) illustrates a mapping that preserves relative
directories under [5.1.1](#clause-5-1-1). Each `a.test.ts` has a matching
output in its own directory. The source `unit/b.test.ts` lacks its output,
while `api/b.test.js` lacks a source in `api`.

<a name="figure-1"></a>

<details open>
<summary>Figure 1 — Source and artifact correspondence</summary>

```text
  Source under src/            Artifact under dist/  Finding
  -----------------            --------------------  --------------

  unit/a.test.ts        ---->  unit/a.test.js        Matched
  unit/b.test.ts        ---->  (absent)              Missing output
  api/a.test.ts         ---->  api/a.test.js         Matched
  (absent)              <----  api/b.test.js         Orphan
```

</details>

### 5.2 Competing inputs

<a name="clause-5-2-1"></a>

**5.2.1** If several source candidates map to one identifier, the system
shall apply a declared precedence rule, evaluate all contributing inputs,
or refuse the ambiguous mapping. Enumeration order shall not decide the
association. A finding based on one preferred source covers only that source.

## 6 Deterministic test discovery and selection

### 6.1 Order and scope

<a name="clause-6-1-1"></a>

**6.1.1** Given an unchanged set of input files and an unchanged selection
configuration, the implementation shall produce the same ordered list of
selected test artifacts on every invocation. The order shall be independent
of the order in which the storage system returns entries.

<a name="clause-6-1-2"></a>

**6.1.2** The system shall apply selection rules to artifact identifiers.
An explicit exclusion shall take precedence over inclusion. The system
shall exclude any designated runner entry point from the selection.

### 6.2 Consistency of operations

<a name="clause-6-2-1"></a>

**6.2.1** The system shall select from the discovered inventory, adding
the expected inventory when completeness verification is enabled. It shall
apply the same rules to both inventories and include each matching
identifier exactly once. Validation, removal and execution shall stay
within the local selection. A configuration error under
[4.2.2](#clause-4-2-2) can prevent selection altogether.

<a name="clause-6-2-2"></a>

**6.2.2** A preparation preview shall report the selected present artifacts,
blocking conditions and proposed removals for the same inputs and options
as actual preparation. It shall leave the build unchanged and load no tests.
A blocked preview shall propose no removals.

## 7 Completeness and freshness verification

### 7.1 Evidence of freshness

<a name="clause-7-1-1"></a>

**7.1.1** The system shall evaluate each matched artifact against the
declared freshness rule before admission. Under a modification-time rule,
an artifact is outdated if a contributing source has a later modification
time. Equal times pass this comparison. The system shall identify both
sides of a failed comparison and block the local selection.

<a name="clause-7-1-2"></a>

**7.1.2** A system claiming that an artifact corresponds to specified input
contents shall compare the inputs and artifact with evidence binding both
to the same build. The claim shall identify the inputs covered. Missing or
inconsistent evidence shall prevent the claim. Time comparisons alone
cannot establish content identity.

### 7.2 Expected outputs

<a name="clause-7-2-1"></a>

**7.2.1** Where completeness verification is enabled, the system shall
block execution of the local selection if any expected identifier assigned
to it lacks a compiled artifact. The diagnostic shall identify the missing
output and the source or inventory entry that requires it.

<a name="clause-7-2-2"></a>

**7.2.2** For a completeness claim, the system shall derive the expected
inventory independently of which outputs remain at inspection time. A run
confined to discovered artifacts shall make no claim that all required
outputs were present.

[Figure 2](#figure-2) shows the checks for one identifier when completeness
verification is enabled. An inspection error leaves the classification
unresolved ([4.2.2](#clause-4-2-2)). An absent required output is missing
([7.2.1](#clause-7-2-1)). A present output without a source is an orphan.
For a matched pair, the freshness check in [7.1.1](#clause-7-1-1)
distinguishes outdated outputs from eligible ones.

<a name="figure-2"></a>

<details open>
<summary>Figure 2 — Artifact validation</summary>

```text
Selected identifier
  |
  +-- Inspection error ----------------------> Unresolved
  |
  +-- Required output absent ----------------> Missing output
  |
  +-- Output present
        |
        +-- No matching source --------------> Orphan
        |
        +-- Source matched
              |
              +-- Freshness check failed ----> Outdated output
              |
              +-- Freshness check passed ----> Eligible
```

</details>

[Table 2](#table-2) summarizes how the observations affect admission.

<a name="table-2"></a>

*Table 2 — Preparation decisions for one local selection*

| Observation | Disposition | Provision |
| --- | --- | --- |
| Unresolved required input or ambiguous mapping without a rule | Block | [4.2.2](#clause-4-2-2), [5.2.1](#clause-5-2-1) |
| Outdated artifact | Block | [7.1.1](#clause-7-1-1) |
| Missing required output with completeness enabled | Block | [7.2.1](#clause-7-2-1) |
| Orphan without removal authority | Block | [8.1.2](#clause-8-1-2) |
| Orphan with removal authority and no blocking condition | Remove within the authorized area | [8.2.1](#clause-8-2-1) |
| Matched artifact passing validation | Retain for execution if preparation succeeds | [9.1.1](#clause-9-1-1) |
| No artifacts remain after successful preparation | Report an empty selection | [11.1.1](#clause-11-1-1) |

A blocking condition takes precedence over every removal or admission
decision in the same local selection.

## 8 Safe removal of obsolete test artifacts

### 8.1 Authorization and order

<a name="clause-8-1-1"></a>

**8.1.1** The implementation shall complete all applicable validation
procedures before initiating the removal of obsolete test artifacts.
If any check blocks preparation, it shall preserve every artifact in the
selection, including orphans already identified.

<a name="clause-8-1-2"></a>

**8.1.2** The system shall require explicit authorization to remove
orphans. In its absence, a selected orphan shall block preparation.
Removal authority shall extend only to positively identified orphans.
An outdated artifact with an existing source requires a rebuild.

### 8.2 Containment and failure

<a name="clause-8-2-1"></a>

**8.2.1** When authorized to remove orphans, the system shall confine
removal to a designated output area within the authorized project
boundary. It shall reject the project root, the source root and any
ancestor of the source root as removal areas.
The containment check shall account for resolved aliases, including
symbolic links. An unresolved boundary shall block removal.

<a name="clause-8-2-2"></a>

**8.2.2** If removal fails, the system shall stop preparation, identify
the failed operation and withhold admission. Any record of completed
removals shall reflect the changes that actually took effect. This
provision gives no assurance of rollback after a storage failure.

## 9 Execution planning and isolation

### 9.1 Admission and plan validity

<a name="clause-9-1-1"></a>

**9.1.1** The system shall load no test before the local selection passes
validation and all requested removals succeed. It shall then form the plan
from the remaining eligible artifacts in selection order.

<a name="clause-9-1-2"></a>

**9.1.2** For an uninterrupted run the executor shall submit each plan
entry once to the engine and no other entries. A retained plan shall not
be rediscovered, filtered or partitioned a second time. Completion order
can differ from plan order. Retries internal to a test engine are outside
the count of submissions.

<a name="clause-9-1-3"></a>

**9.1.3** Where preparation and execution are separate calls, the supplier
shall state what the plan preserves and who detects changes. For a plan
that records paths alone, the operator shall maintain the assessed build
or prepare a new plan after a change. An executor claiming automatic
change detection shall reject or revalidate an affected plan before use.

[Figure 3](#figure-3) follows one local selection from discovery to
reporting. Failed validation prevents removal ([8.1.1](#clause-8-1-1)).
If an authorized removal fails, preparation stops before any test loads
([8.2.2](#clause-8-2-2)). After successful preparation, only a
nonempty plan reaches the engine under [9.1.1](#clause-9-1-1) and
[11.1.1](#clause-11-1-1).

<a name="figure-3"></a>

<details open>
<summary>Figure 3 — Execution lifecycle</summary>

```text
Discover and select artifacts
    |
    v
Validate local selection ----------- blocked ---> No removal or execution
    |
    | passed
    v
Remove authorized orphans, if any -- failure ---> No execution
    |
    | complete
    v
Form execution plan ---------------- empty -----> Report empty selection
    |
    | nonempty
    v
Execute plan
    |
    v
Report run outcome
```

</details>

### 9.2 Execution controls

<a name="clause-9-2-1"></a>

**9.2.1** The executor shall honor the selected isolation boundary and any
declared limit on simultaneous artifact executions. A claim of separate
processes per artifact requires distinct process instances. A claim of
shared execution shall identify the state that can persist between calls.

<a name="clause-9-2-2"></a>

**9.2.2** The system shall reject unsupported combinations of execution
controls supplied at preparation time before removal or execution.
Controls first supplied to an executor shall be checked before it loads
any test. A rejected setting shall not fall back to a different mode.

## 10 Distributed execution and sharding

### 10.1 Assignment and authority

<a name="clause-10-1-1"></a>

**10.1.1** Workers shall use the same build inventory, selection rules,
assignment rule and shard count. The system shall reject an invalid shard
identifier or count before any removal or execution. Assignment shall be
repeatable for the same inputs.

<a name="clause-10-1-2"></a>

**10.1.2** Each worker shall apply preparation decisions only to its assigned
identifiers, including expected identifiers with missing outputs. Where
workers can remove artifacts, the operator shall preserve the common
assignment by fixing it before the first removal or providing separate
copies of the same input state.

### 10.2 Coverage of the logical run

<a name="clause-10-2-1"></a>

**10.2.1** For a fixed selection and partition count, the union of all
partitions shall equal the complete selection. The intersection of any two
distinct partitions shall be empty. These conditions apply before removal.
An empty shard is possible.

<a name="clause-10-2-2"></a>

**10.2.2** A coordinator claiming success for the logical run shall account
for every assigned shard of the same build and selection. It shall withhold
success for an absent result, conflicting results, an unsuccessful worker
or a result from another build. A retransmission shall not increase coverage.
An individual worker's success establishes only its local outcome.

[Figure 4](#figure-4) illustrates one assignment rule for nine identifiers.
The three workers take every third entry, starting at positions one, two
and three respectively. Each identifier belongs to exactly one worker
under [10.2.1](#clause-10-2-1). The coordinator checks coverage and each
worker's result before declaring the logical run successful
([10.2.2](#clause-10-2-2)).

<a name="figure-4"></a>

<details open>
<summary>Figure 4 — Distributed execution</summary>

```text
                  [ A B C D E F G H I ]
                            |
                  Round-robin assignment
                            |
        +-------------------+-------------------+
        |                   |                   |
        v                   v                   v
    Worker 1            Worker 2            Worker 3
    [ A D G ]           [ B E H ]           [ C F I ]
        |                   |                   |
    Result 1            Result 2            Result 3
        |                   |                   |
        +-------------------+-------------------+
                            |
                            v
                Verify coverage and results
                            |
                            v
                   Logical run outcome
```

</details>

## 11 Result reporting and failure semantics

### 11.1 Outcome of an invocation

<a name="clause-11-1-1"></a>

**11.1.1** The system shall communicate the disposition in
[Table 3](#table-3) through its documented interface. When several
conditions apply, a failure shall take precedence over success. An
interface sharing one failure code across conditions shall provide
diagnostics or structured data that distinguish them.

<a name="table-3"></a>

*Table 3 — Observable outcomes*

| Condition | Required observation |
| --- | --- |
| Preparation blocked | Unsuccessful preparation with its cause and no test execution |
| Empty plan | Empty selection, no engine invocation and no successful test run |
| Unsuccessful case or failing suite hook under the declared engine policy | Unsuccessful run even if other cases passed |
| Cancellation or engine failure | Unsuccessful or interrupted run with the cause available |
| Required report cannot be delivered | Reporting failure visible to the caller |
| Nonempty plan completed successfully and all required output delivered | Successful run scoped to that plan |

<a name="clause-11-1-2"></a>

**11.1.2** With the same engine events and successful output delivery,
a change of report format shall preserve the run outcome. The system shall
keep test failures distinguishable from failures of its reporting channel.

### 11.2 Structured results

<a name="clause-11-2-1"></a>

**11.2.1** A structured report shall use its declared format and keep
unrelated diagnostics outside the serialized document. When it lists
individual cases, each reported outcome count shall agree with the
corresponding case records. A suite container shall not add a case.
A failure outside a case shall remain observable even if all cases passed.

<a name="clause-11-2-2"></a>

**11.2.2** A producer selecting CTRF 0.3.0 shall satisfy the provisions
cited in [Clause 2](#2-normative-references). It shall report one final
record per case, account for every record in the status totals and keep
global errors outside those totals. It shall document its translation of
engine-specific statuses, including deferred and cancelled tests.

<a name="clause-11-2-3"></a>

**11.2.3** Where traceability to a build is claimed, the system shall
supply an unambiguous association between the report, the build, the
selection and the shard where applicable. An external run record may
supply this evidence. Identical case names in different builds shall
not establish the association.

## 12 Conformance assessment

### 12.1 Evidence

<a name="clause-12-1-1"></a>

**12.1.1** The evaluator shall apply [Annex A](#annex-a) to the identified
configuration. The record shall identify the draft revision, system and
build, environment, operator, applicable capabilities and assessment date.
It shall preserve the expected inventory and the observations needed to
repeat the comparison.

<a name="clause-12-1-2"></a>

**12.1.2** For each provision the evaluator shall record the clause,
condition, procedure, expected and observed outcomes, evidence location and
finding. One observation may support several findings. A disposition of
*not applicable* requires a reason tied to the configuration or the role
under assessment.

### 12.2 Findings

<a name="clause-12-2-1"></a>

**12.2.1** The evaluator shall determine the overall finding in this order.

1. One or more demonstrated violations yield **nonconforming**.
2. Otherwise, missing, conflicting or insufficient evidence for an
   applicable requirement yields **conformance not established**.
3. Verification of every applicable requirement yields **conforming**.

<a name="clause-12-2-2"></a>

**12.2.2** The evaluator shall limit the finding to the recorded subject
and draft revision. Extending a finding to a changed build, configuration
or edition requires identifying affected provisions and repeating their
procedures. A successful test run alone confers no certification.

<a name="annex-a"></a>

## Annex A (proposed normative) — Verification procedures

Apply the procedures below to each applicable provision. Use disposable
copies of a controlled build. Restore the baseline before each independent
trial. For a destructive operation use a test double or an isolated storage
area containing only test data. Retain a record of the initial state, the
invocation, the events in order, the final state and the outcome.

### A.1 Establish the assessment boundary

**Applicable provisions** — [4.1.1](#clause-4-1-1), [4.1.2](#clause-4-1-2),
[4.2.1](#clause-4-2-1) and [4.2.2](#clause-4-2-2).

1. Obtain the declarations and identify the component responsible for each
   decision. Build three passing artifacts. Record the intended identifiers
   independently of the system's discovery output. Arrange to observe the
   first load of each artifact and every removal.
2. Run once with stable inputs. For a concurrency claim, replace an input
   during preparation and identify the version actually used.
3. Supply an invalid configuration, then simulate an unreadable required
   source location with removal enabled where supported.

**Acceptance criterion** — The declarations account for the observed
configuration. The stable run admits the intended artifacts. Concurrent
change is isolated or prevents success. Each unresolved input produces a
diagnostic, no removals and no test loads.

### A.2 Resolve correspondence

**Applicable provisions** — [5.1.1](#clause-5-1-1), [5.1.2](#clause-5-1-2)
and [5.2.1](#clause-5-2-1).

1. Place like-named inputs in distinct directories. Change just one source.
   Record the affected output identifier.
2. Offer an output as its own source, directly and through a supported
   alias. Observe how the system classifies it.
3. Map two candidate inputs to one identifier. Make each candidate newer
   in turn and repeat with reversed creation order.

**Acceptance criterion** — Each directory retains its own association.
Self-reference supplies no source evidence. The competing inputs yield
the documented choice, combined check or refusal on both repetitions.

### A.3 Repeat selection and preview

**Applicable provisions** — [6.1.1](#clause-6-1-1), [6.1.2](#clause-6-1-2),
[6.2.1](#clause-6-2-1) and [6.2.2](#clause-6-2-2).

1. Use nested and adjacent paths. Present the same inventory in two
   enumeration orders. Compare ordered sequences before test execution.
2. Include a designated runner and a path matching both inclusion and
   exclusion. Place invalid outputs outside the selection. Repeat with an
   excluded expected output missing.
3. If preview is available, compare a preview with preparation on a fresh
   copy for both a removable orphan and a blocked selection.

**Acceptance criterion** — The sequences agree exactly with the expected
identifiers and their declared order. No excluded identifier affects the
decision. Preview changes no files, loads no tests and predicts the
blocking conditions and removals observed during preparation.

### A.4 Distinguish freshness from completeness

**Applicable provisions** — [7.1.1](#clause-7-1-1), [7.1.2](#clause-7-1-2),
[7.2.1](#clause-7-2-1) and [7.2.2](#clause-7-2-2).

1. For a time comparison, set the source time earlier than, equal to and
   later than the output time. Read back the stored times at the precision
   of the assessment environment. For other methods create one matching
   and one mismatched pair using the declared evidence.
2. Change the source contents while preserving the recorded time. For a
   content claim, also replace the output and then withhold the evidence
   tying it to the inputs in separate trials.
3. Remove one required output from an otherwise complete build. Compare
   discovery with completeness verification where both modes exist.

**Acceptance criterion** — Each comparison follows its declared rule.
An outdated pair is identified and blocks execution. Unverified content
receives no identity claim. Completeness verification identifies the
removed output and prevents all test loads in its local selection.

### A.5 Exercise removal authority and failure

**Applicable provisions** — [8.1.1](#clause-8-1-1), [8.1.2](#clause-8-1-2),
[8.2.1](#clause-8-2-1) and [8.2.2](#clause-8-2-2).

1. Introduce an orphan alongside a valid pair. Attempt preparation without
   authorization and, where supported, with authorization.
2. Order the orphan before an outdated pair. Repeat with a missing required
   output when completeness is enabled. Record the first attempted removal,
   if any.
3. Substitute the project root, source root, an ancestor of the source root
   and a link to an area outside the project as removal targets.
4. In a valid output area introduce two orphans. Simulate failure of the
   second removal and compare the actual state with the diagnostic.

**Acceptance criterion** — Only the authorized, unblocked trial removes
the intended orphan and proceeds. A blocking condition or disallowed
target prevents every removal. The induced storage failure stops execution
and leaves no false assertion about which files were removed.

### A.6 Observe admission, plan use and isolation

**Applicable provisions** — [9.1.1](#clause-9-1-1), [9.1.2](#clause-9-1-2),
[9.1.3](#clause-9-1-3), [9.2.1](#clause-9-2-1) and [9.2.2](#clause-9-2-2).

1. Record validation, removal, plan entries, engine submissions and test
   loads separately. Compare an uninterrupted run with a blocked trial.
2. Where a plan can be retained, exercise its documented change policy.
   Change an input after preparation. Have the operator prepare again or
   present the changed build to the automatic check, as applicable.
3. Record worker identities and lifetimes. Hold the first execution open
   while another is ready under a limit of one. Supply an unsupported
   control combination at each interface that accepts it.

**Acceptance criterion** — A blocked trial submits nothing. Each eligible
entry is submitted exactly once after preparation. The documented owner
handles plan invalidation. Worker identities and overlapping lifetimes
satisfy the controls. Rejected settings have no subsequent execution effects.

### A.7 Account for distributed work

**Applicable provisions** — [10.1.1](#clause-10-1-1), [10.1.2](#clause-10-1-2),
[10.2.1](#clause-10-2-1) and [10.2.2](#clause-10-2-2).

1. Record the undivided selection. On identical copies request one shard,
   two shards and more shards than identifiers. Repeat each assignment.
   Record identifiers before removal, including missing expected outputs.
2. Count the assignments of each identifier across workers. Try an invalid
   index and count. If supported, place an orphan in one shard and a
   missing output in another. Observe each worker's decisions.
3. For a coordinator, supply a complete result set. In separate trials omit
   one result, add a duplicate, supply conflicting results, report a worker
   failure and substitute a result from a different build.

**Acceptance criterion** — Each selected identifier occurs once across
each partitioning and stays with the same worker on repetition. No other
identifier occurs. Invalid requests have no side effects. A worker acts
only on its assignment. Duplicate delivery cannot fill a gap. Incomplete,
failed or inconsistent evidence cannot yield overall success.

### A.8 Observe execution and reporting failures

**Applicable provisions** — [11.1.1](#clause-11-1-1), [11.1.2](#clause-11-1-2),
[11.2.1](#clause-11-2-1), [11.2.2](#clause-11-2-2) and
[11.2.3](#clause-11-2-3).

1. Exercise each condition in [Table 3](#table-3). Include a suite with
   passing cases and a failing teardown. Record the engine events and
   caller-visible disposition. Fail a required write on an otherwise
   successful run.
2. Repeat with each declared format. Include test output, nested groups,
   identical case names, a skipped case and each supported deferred or
   cancelled outcome. Recompute counts from individual case records.
3. For CTRF, validate the document against the dated schema. Check the
   status mapping, counts, time units and global errors separately.
   For a traceability claim, exchange two reports with the same case names
   from different builds and inspect the resulting associations.

**Acceptance criterion** — The caller can distinguish the recorded
conditions. Delivered reports preserve the engine result, separate global
errors from case totals and satisfy the selected format. Claimed build
associations survive the exchange or expose the mismatch.

### A.9 Review the assessment record

**Applicable provisions** — [12.1.1](#clause-12-1-1), [12.1.2](#clause-12-1-2),
[12.2.1](#clause-12-2-1) and [12.2.2](#clause-12-2-2).

1. Trace each numbered requirement to its finding and evidence or to a
   reason for inapplicability. Recompute the overall finding.
2. In copies of an otherwise complete passing record, first remove one
   required observation, then introduce a demonstrated violation.
3. Change the identified configuration and inspect the basis for carrying
   earlier findings forward.

**Acceptance criterion** — The record permits independent reconstruction.
The incomplete record yields *conformance not established*. The violation
yields *nonconforming* even when evidence is missing elsewhere. Any extended
finding identifies the affected provisions and the repeated checks.

<a name="annex-b"></a>

## Annex B (informative) — Reference test cases

### B.1 A missing artifact and an orphan in the same selection

A build inventory requires `a`, `b` and `c`. Storage contains `a`, `c` and
`old`. The latter has no source. The two inventories have the same size.
[Figure 5](#figure-5) shows the discrepancies revealed by comparing
identifiers.

<a name="figure-5"></a>

<details open>
<summary>Figure 5 — Comparison before authorized removal</summary>

```text
Expected    a    b    c    -
Present     a    -    c    old

Missing b  --->  Block preparation  --->  Load no tests
                         |
                         +------------->  Retain old
```

</details>

With completeness verification and removal enabled, the absence of `b`
blocks the whole local selection under [7.2.1](#clause-7-2-1). The system
retains `old` under [8.1.1](#clause-8-1-1). [Table B.1](#table-b-1) shows
how one observation can support separate findings.

<a name="table-b-1"></a>

*Table B.1 — Illustrative assessment record for Figure 5*

| Clause | Procedure | Required outcome | Example observation | Finding |
| --- | --- | --- | --- | --- |
| [7.2.1](#clause-7-2-1) | [A.4](#a4-distinguish-freshness-from-completeness) | Identify the missing output and prevent execution | Diagnostic names `b` and its source. Load log is empty. | Conforming |
| [8.1.1](#clause-8-1-1) | [A.5](#a5-exercise-removal-authority-and-failure) | Preserve all artifacts | Removal log is empty. Final inventory is `a, c, old`. | Conforming |

A third observation, that no test failed, would add no evidence for either
finding. No test started.

### B.2 Assignment before validation

Consider the ordered selection `a, b, c, d, e`, with missing output `b`
and orphan `d`. One possible rule assigns position `p`, counting from
one, to worker `1 + ((p - 1) mod n)` for `n` workers.
[Table B.2](#table-b-2) applies the rule with two workers.

<a name="table-b-2"></a>

*Table B.2 — Two workers with completeness verification and removal enabled*

| Worker | Assigned identifiers | Observation | Expected action |
| --- | --- | --- | --- |
| 1 | `a, c, e` | All three pairs are current | Submit `a, c, e` |
| 2 | `b, d` | `b` is missing and `d` has no source | Report `b`, retain `d` and submit nothing |

The assignment satisfies [10.2.1](#clause-10-2-1) even though the logical
run fails. Receiving worker 1's report twice cannot account for worker 2
under [10.2.2](#clause-10-2-2). Other assignment rules can satisfy the
same requirements.

### B.3 A passing case and a failing teardown

One group registers a single test. Its assertion passes. A teardown hook
then raises an error. A consistent case summary records one pass and zero
failed cases. The caller still receives an unsuccessful run. In CTRF the
hook error can be recorded in `results.errors`. Counting the group as a
second, failed case would distort the case totals under
[11.2.1](#clause-11-2-1).

<a name="annex-c"></a>

## Annex C (informative) — Reference implementation assessment

### C.1 Subject and method

This pilot examined two source revisions on 2026-12-17 under Linux x86-64,
Node.js 24.22.3 and TypeScript 7.0.2. Each revision was compiled separately
from its tracked sources with its own `tsconfig.json`.

- **R** — [fwa 2.2.0](https://github.com/Woodger-Inc/fwa/tree/bf5ba0068a6d9036ba29560efde81a54cac45570),
  release revision `bf5ba00`.
- **D** — [development revision 6dac728](https://github.com/Woodger-Inc/fwa/tree/6dac7287fa1b3b256a91032617c72c5aec9d3149).
  The sharding and CTRF observations in [C.4](#c4-additional-capabilities)
  apply only to this revision. Both revisions carry the same package
  version string.

#### C.1.1 Initial conditions

The project contained three source tests, `src/a.test.ts`, `src/b.test.ts`
and `src/c.test.ts`. Each module registered one passing case named after
its identifier. In the tables, `a`, `b` and `c` denote the corresponding
JavaScript artifacts in `dist`, such as `dist/a.test.js`.

The compiler used `src` as the source root and `dist` as the output root.
It included all `.ts` files under the source root, including subdirectories.
The build used the Node20 module setting, an ES2023 target, Node.js type
definitions and strict type checking. The runner's completeness check
could be enabled independently of the compiler settings.

#### C.1.2 Trial procedure

1. The evaluator compiled the project and retained the compiler's list of
   three emitted paths as the independent inventory.
2. Each trial started from a fresh copy of the build with no load markers.
   Source modification times were set to 1700000000 and output times to
   1700000010 in Unix seconds.
3. The evaluator applied the change specified for the trial. For trials
   involving an orphan, the evaluator added `dist/old.test.js` without a
   corresponding source. Loading this artifact would create `old.loaded`
   and then raise an error.
4. The evaluator started the selected runner revision from the project
   root with the indicated settings and default process isolation.

#### C.1.3 Observations

On loading, each test module wrote its process identifier to a separate
marker file in the project root, such as `a.loaded`. This happened before
test registration. The evaluator recorded the markers, exit code,
diagnostics and remaining artifacts. A marker establishes that a module
loaded. It gives no evidence of load order, repeated loads or case success.

### C.2 Observations common to R and D

[Table C.1](#table-c-1) records the results reproduced on both revisions.
Under the default settings, the runner checked the discovered artifacts
without requiring all expected outputs or authorizing orphan removal.

<a name="table-c-1"></a>

*Table C.1 — Preparation and admission observations on both revisions*

| ID | Change to the fixture | Trial conditions | Exit | Load markers | Other evidence |
| --- | --- | --- | --- | --- | --- |
| C1 | None | Completeness check enabled | 0 | `a, b, c` | Three artifacts admitted |
| C2 | Remove `b` | Defaults | 0 | `a, c` | Discovery covered the remaining outputs |
| C3 | Remove `b` | Completeness check enabled | 1 | None | Missing output diagnostic identifies `b` |
| C4 | Remove `b` | Completeness check enabled, paths containing `b.test` excluded | 0 | `a, c` | Excluded output is outside the check |
| C5 | Add `old` | Defaults | 1 | None | `old` retained |
| C6 | Add `old` | Completeness check enabled, removal authorized | 0 | `a, b, c` | `old` removed |
| C7 | Add `old` and remove `b` | Completeness check enabled, removal authorized | 1 | None | `old` retained |
| C8 | Add `old` and set the source time of `b` to 1700000020 | Completeness check enabled, removal authorized | 1 | None | Outdated pair reported and `old` retained |
| C9 | Same as C7 | Preview of C7 in JSON | 1 | None | One missing output, one orphan and no proposed removals |
| C10 | None | Only paths containing `absent` selected | 1 | None | Empty selection reported |

C2 and C3 exercise [A.4](#a4-distinguish-freshness-from-completeness).
C5–C9 support the authorization and blocking decisions in
[A.5](#a5-exercise-removal-authority-and-failure). In C7 and C8 the final
file inventory alone cannot establish the order of internal checks.

In both control trials, the evaluator supplied the same three paths from
the compiler inventory directly to the Node.js 24.22.3 test runner. The
runner executed three cases with the complete build and two with artifact
`b` missing. Both runs returned zero. The control included no separate
completeness check.

### C.3 Limits of the evidence

#### C.3.1 Modification times

In a separate trial, the evaluator changed source test `b` to fail and
set its modification time equal to that of the retained output. With
completeness verification enabled, both revisions loaded all three
artifacts and returned zero. This agrees with the
[documented freshness check](https://github.com/Woodger-Inc/fwa/blob/2.2.0/docs/stale-compiled-tests.md#freshness-check-scope).
The observation cannot support a claim under [7.1.2](#clause-7-1-2).

#### C.3.2 Competing sources

A second candidate `src/b.test.tsx` with time
1700000020 was added after compilation. With `src/b.test.ts` present,
both revisions admitted `b`. Removing the `.ts` candidate made the preview
identify the `.tsx` pair as outdated. This is consistent with the
[declared precedence](https://github.com/Woodger-Inc/fwa/blob/2.2.0/docs/typescript-config.md#expected-layout).
The trial examined output matching only. The fixture's include pattern
does not select `.tsx` as a required input.

#### C.3.3 Interruption during removal

Two additional trials recorded removal attempts in a disposable project
with orphans `x` and `y`. Both revisions ran with completeness verification
enabled and removal authorized. With `b` missing, preparation stopped before
any removal attempt. With all required outputs present, the first removal
succeeded and the evaluator simulated an input/output error (`EIO`) on
the second attempt. The runner reported the error for `y`. The file `x`
was gone, `y` remained and no test loaded. These trials illustrate
validation before removal under [8.1.1](#clause-8-1-1) and a storage
failure during removal under [8.2.2](#clause-8-2-2).

#### C.3.4 Plan validity

The [two-phase API](https://github.com/Woodger-Inc/fwa/blob/2.2.0/docs/api.md#public-api)
records paths. Its caller is responsible for preparing again after input
changes. The pilot used a new invocation for every trial.

### C.4 Additional capabilities

For [revision D](https://github.com/Woodger-Inc/fwa/blob/6dac7287fa1b3b256a91032617c72c5aec9d3149/docs/usage.md),
the evaluator divided each selection into two shards and enabled
completeness verification. Each worker received a separate copy of the
same build. [Table C.2](#table-c-2) pairs the worker results for each
input state.

<a name="table-c-2"></a>

*Table C.2 — Shard observations on D*

| ID | Fixture | Worker 1 | Worker 2 |
| --- | --- | --- | --- |
| D1 | Complete | Loads `a, c` and exits 0 | Loads `b` and exits 0 |
| D2 | Remove `b` | Loads `a, c` and exits 0 | Reports `b`, loads nothing and exits 1 |
| D3 | Add `old` and authorize removal | Retains `old`, loads `a, c` and exits 0 | Removes `old`, loads `b` and exits 0 |

D1 and D2 show the effect of reserving a position for an expected output.
D3 exercises the limits of worker authority in [10.1.2](#clause-10-1-2).
No coordinating service was assessed.

The five trials in [Table C.3](#table-c-3) used completeness verification
and CTRF reporting. For D7 and D8 the evaluator replaced the contents of
artifact `b` after compilation and selected only paths containing `b.test`
to isolate reporting. All five reports passed validation against the
schema in [Clause 2](#2-normative-references). The evaluator also
recomputed the counts from the individual case records.

<a name="table-c-3"></a>

*Table C.3 — CTRF observations on D*

| ID | Input | Case records | Exit |
| --- | --- | --- | --- |
| D4 | D1, worker 1 | Two passed | 0 |
| D5 | D1, worker 2 | One passed | 0 |
| D6 | Only paths containing `absent` selected | Empty array | 1 |
| D7 | One group with a pass, a failure, a skipped case and a TODO | One each of `passed`, `failed`, `skipped` and `pending` | 1 |
| D8 | One passing case followed by a throwing group teardown | One passed, with the teardown failure in `results.errors` | 1 |

The [reporter in D](https://github.com/Woodger-Inc/fwa/blob/6dac7287fa1b3b256a91032617c72c5aec9d3149/src/infrastructure/ctrf.ts)
maps TODO to `pending` and cancellation to `other`. A separate
[simulated timeout](https://github.com/Woodger-Inc/fwa/blob/6dac7287fa1b3b256a91032617c72c5aec9d3149/src/suite.test.ts#L702-L745)
produced one `other` record with `rawStatus` set to `cancelled`. The
asynchronous API returned an unsuccessful run.

### C.5 Finding and further review

**Conformance not established** for either revision under
[12.2.1](#clause-12-2-1). These observations cover selected conditions.
The pilot left parts of [A.6](#a6-observe-admission-plan-use-and-isolation)
and [A.8](#a8-observe-execution-and-reporting-failures) unverified,
including the full range of isolation and cancellation paths. The control
in C.2 supplies no evidence of adoption by an independent implementer.

Before an approval decision, a useful next review would apply Annex A to
a separately developed system, compare findings from two evaluators and
record the disposition of disagreements against the affected provisions.
An approved edition would identify the adopted text, publication date and
effective date separately from any package release.

## Bibliography

The following sources provide background and describe the tools used in
the pilot. The ISO catalog abstracts identify the scope of the related
publications. No claim of conformity to those publications is made.

- ISO/IEC/IEEE. [*29119-2:2021 — Software testing — Part 2: Test processes*](https://www.iso.org/standard/79428.html).
  Second edition, 2021-10.
- ISO/IEC/IEEE. [*29119-3:2021 — Software testing — Part 3: Test documentation*](https://www.iso.org/standard/79429.html).
  Second edition, 2021-10.
- Woodger Inc. [*ICORE 1 — Node.js applications — Command-line interfaces*](https://github.com/Woodger-Inc/icore/blob/9a034e1cb9313709e503dee07261ac4c877e56d4/docs/icore-1.md).
  Working Draft 0.1, 2026-12-16. Related requirements for invocation and
  failure handling.
- Microsoft. *TypeScript TSConfig Reference*,
  [`rootDir`](https://www.typescriptlang.org/tsconfig/rootDir.html),
  [`outDir`](https://www.typescriptlang.org/tsconfig/outDir.html) and
  [`listEmittedFiles`](https://www.typescriptlang.org/tsconfig/listEmittedFiles.html).
  Consulted 2026-12-17 for the TypeScript 7.0.2 fixture.
- Node.js. [*Test runner*](https://nodejs.org/download/release/v24.22.3/docs/api/test.html).
  Node.js 24.22.3 documentation, consulted 2026-12-17.
