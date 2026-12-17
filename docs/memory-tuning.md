# Memory On MiniSE

The admin dashboard reports used JVM heap, not total process/container RAM.
Metaspace, compiled code, native allocations, thread stacks and file cache are
separate. A 189 MB heap reading does not mean Docker should report 189 MB.

## Runtime Adjustment: 2026-12-12

Applied to the existing EverLoad JVM without restarting the container:

```text
-XX:MinHeapFreeRatio=20
-XX:MaxHeapFreeRatio=40
-XX:G1PeriodicGCInterval=120000
```

G1 periodic collection remains concurrent. These options reduce retained empty
heap and permit reclaiming unused committed heap during idle periods; they do
not set a hard RAM cap or prevent the heap from growing under load. No Full GC,
cache deletion, database mutation or restart was requested to apply them.

The same options were merged into `JAVA_TOOL_OPTIONS` in MiniSE's private
production Compose configuration, preserving existing options. Its protected
backup and adjustment manifest are stored on MiniSE under
`/srv/stacks/everload/releases/20261212-memory`.

An initial one-time `jcmd 1 System.trim_native_heap` returned approximately
109 MiB of unused native allocation. This is not a recurring scheduled job.
Subsequent snapshots showed committed heap falling from 244 to 124 MiB and
Docker usage changing from about 868 to 729-772 MiB. Measurements vary with
traffic; this is not evidence that every source of memory growth is resolved.

Rollback: restore the three live values to 40, 70 and 0, respectively, and remove
only these added options from the private Compose environment. Do not replace
the entire Compose file with an old backup after unrelated services change.

Reference: [Java 21 options](https://docs.oracle.com/en/java/javase/21/docs/specs/man/java.html)
and [diagnostic commands](https://docs.oracle.com/en/java/javase/21/docs/specs/man/jcmd.html).
