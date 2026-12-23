# Target workflows

These diagrams describe the proposed architecture. The “Local version” column in the [roadmap](../ROADMAP.md) shows what works in v0.5.

## 1. Boundary between private memory and shared content

```mermaid
flowchart TD
    A["Claude Code or Codex"] --> B["Project hook"]
    A --> C["Knowledge MCP"]
    B --> D["Ticket for the turn"]
    D --> C
    C --> E["Private SQLite store"]
    E --> F["Verification worker"]
    F --> G["Verified lessons"]
    G --> C
    F --> H["Filtered proposal"]
    H --> I{"Does the document owner approve?"}
    I -->|Yes| J["Markdown in the canonical repository"]
    I -->|Not yet| K["Keep the draft private"]
    J --> L["Website and index"]
    J --> C
```

## 2. Start a turn and select context

```mermaid
sequenceDiagram
    participant D as Duy
    participant A as AI
    participant H as Hook
    participant M as MCP
    participant S as Private memory
    D->>A: Assign a task
    H->>H: Check project and scope
    H-->>A: Ticket and brief instructions
    A->>M: recall_lessons by topic
    M->>S: Filter by status and version
    S-->>M: Current lessons
    M-->>A: Conclusions, sources and conditions
    A->>M: search_docs then read_doc
    M-->>A: Relevant excerpts
    A->>A: Check against the implementation
```

## 3. Keep evidence as you work

```mermaid
flowchart TD
    A["Test, feedback or compaction"] --> B{"Any new findings?"}
    B -->|No| C["Continue working"]
    B -->|Yes| D["Distill the evidence"]
    D --> E{"Safe and within scope?"}
    E -->|No| F["Discard the data and keep the reason code"]
    E -->|Yes| G["Attach the ticket and event ID"]
    G --> H{"Does the checkpoint already exist?"}
    H -->|Yes| C
    H -->|Not yet| I["Save a local checkpoint"]
    I --> C
```

## 4. Finish the task

```mermaid
sequenceDiagram
    participant A as AI
    participant H as Stop hook
    participant M as MCP
    participant S as SQLite
    opt AI forgets to close the turn
        H->>S: Check for an open ticket
        H-->>A: Remind once
    end
    A->>M: finish_task with 0 to 3 lessons
    M->>M: Check schema, permissions and content
    alt Invalid data
        M-->>A: Reject without saving the payload
    else No findings
        M->>S: Close with an empty list
    else New evidence
        M->>S: Save candidates and verification tasks
        S-->>M: Receipt with IDs
        M-->>A: Confirm the write
    end
```

## 5. Consolidation worker

```mermaid
flowchart TD
    A["New data arrives or a review falls due"] --> B{"Any pending work?"}
    B -->|No| C["Sleep without calling the model"]
    B -->|Yes| D["Claim the batch for processing"]
    D --> E["Find duplicates and sources"]
    E --> F{"Can we verify the evidence?"}
    F -->|Sufficient and low risk| G["Update private memory"]
    F -->|Need more facts| H["Wait for verification"]
    F -->|Conflicting sources| I["Keep separate for comparison"]
    G --> J["Save a revision and update the index"]
    H --> K["Save the result and processing checkpoint"]
    I --> K
    J --> K
```

## 6. Duplicate content or different conditions

```mermaid
flowchart TD
    A["New candidate"] --> B{"Does the content key match?"}
    B -->|Yes| C["Return the receipt or add a source"]
    B -->|No| D["Filter by project, component and version"]
    D --> E["Find notes with similar meanings"]
    E --> F{"How do they relate?"}
    F -->|Same conclusion| G["Merge when conditions match"]
    F -->|Different environments| H["Keep two linked notes"]
    F -->|Contradictory| I["Flag a dispute"]
    F -->|No relationship yet| J["Keep the new candidate"]
```

## 7. Source changes and documentation review

```mermaid
flowchart TD
    A["Git diff or Markdown change"] --> B["Match paths by component"]
    B --> C["Identify affected documents and notes"]
    C --> D["Suspend use of old conclusions"]
    D --> E{"Has anyone verified the new source?"}
    E -->|Still correct| F["Update the last check"]
    E -->|Needs correction| G["Create a diff against the original document"]
    E -->|Insufficient evidence| H["Wait for another check"]
    G --> I["Check privacy and links, run tests and build"]
    I --> J{"Ready to share?"}
    J -->|Yes| K["Submit the proposal for approval"]
    J -->|No| L["Keep it local"]
```

## 8. Lesson lifecycle

```mermaid
stateDiagram-v2
    [*] --> Captured
    Captured --> Rejected: Unsafe
    Captured --> Pending: Awaiting evidence
    Pending --> Verified: Verification passed
    Pending --> Rejected: Incorrect
    Verified --> Stale: Source changed or review due
    Verified --> Disputed: Conflict found
    Stale --> Verified: Verified again
    Disputed --> Verified: Resolved
    Disputed --> Superseded: Replacement revision available
    Stale --> Superseded: Replacement revision available
    Superseded --> Archived
```

In [store.mjs](../scripts/learning/store.mjs), either a reviewer or an excerpt check can grant `approved` status. The `flag` function computes `source-changed` and `review-due` when reading a record.

## 9. From documentation to the sidebar

```mermaid
flowchart TD
    A["Original Markdown"] --> C["Build the catalog"]
    B["Module configuration and order"] --> C
    C --> D["Modules"]
    C --> E["Reference"]
    C --> F["Links between documents"]
    D --> G["Overview and Chapters"]
    E --> H["Runbooks, APIs, ADRs and RFCs"]
    G --> I["One URL per document"]
    H --> I
    F --> I
    I --> J["On-page table of contents"]
```
