# Performance measurements

Windows 10.0.26300, Intel Core Ultra 9 285H, Node v26.13.1. A single process hosted ten clients and one in-memory server on loopback. Each round issued one insertion per client, waited for all replicas, advanced their mirrors and compared the complete strings. Timing includes 15 ms batching and polling. Initial synchronization excludes handshake. RSS covers all clients and the server together.

| Initial bytes | Rounds | Initial sync ms | Round p50 ms | Round p95 ms | Received bytes | RSS MiB | Recovery ms |
| ------------- | -----: | --------------: | -----------: | -----------: | -------------: | ------: | ----------: |
| 65,536        |     30 |           16.18 |        30.90 |        44.76 |        215,220 |  127.54 |      438.58 |
| 1,048,275     |     30 |           81.63 |        48.29 |        59.69 |        215,220 |  151.81 |      575.43 |
| 65,536        |  1,000 |           22.26 |       113.03 |       227.85 |      7,486,250 |  247.19 |      647.32 |

The short cases ran after the final build. The stress case ran earlier during hardening, alongside a Docker build. The 10,000 insertions converged, but tail latency and memory usage were higher. Repeat with profiling and representative database contention before making capacity decisions. These single runs are not service guarantees.

Run pnpm benchmark. Set SIZE to 1048576 for the large case, or ROUNDS to 1000 for the longer run. The harness reserves ten bytes per round plus one for a final recovery edit to avoid exceeding the byte limit.

Bytes count received client application payloads during editing and exclude outgoing requests, initial sync, transport headers and recovery. Recovery includes jitter. Results exclude VS Code painting, external networks, TLS and database latency.

## Persistent editing

Run `pnpm benchmark:db` with Docker running. Each backend gets two rooms with five writers each and a 64 KiB document per room. In each of 1,000 rounds every writer inserts a distinct character at position zero. Timing includes waiting for all acknowledgments, checking inserted characters and comparing all ten mirrors. The test reopens storage and verifies both documents. RSS samples include clients and relay, excluding database processes.

| Backend       |  Edits | Snapshot writes | Seconds | Edits/s | Round p50 ms | p95 ms | p99 ms | Peak RSS MiB |
| ------------- | -----: | --------------: | ------: | ------: | -----------: | -----: | -----: | -----------: |
| SQLite        | 10,000 |           2,011 |  114.19 |    87.6 |       107.69 | 196.08 | 225.00 |        249.8 |
| PostgreSQL 16 | 10,000 |           2,011 |  134.00 |    74.6 |       128.64 | 227.58 | 262.66 |        232.1 |

Both runs finished with zero errors or disconnects and exact reloads. A separate 60-round comparison on the same machine measured the effect of batching. SQLite writes fell from 600 to 121 and p95 from 160.70 to 70.96 ms. PostgreSQL writes fell from 600 to 120 and p95 from 130.72 to 72.93 ms. The longer runs had higher latency. Each save still serializes a complete room.

## Network partitions

Run `pnpm test:partitions` with Docker running. Local TCP proxies silently drop traffic without immediately closing sockets. Tests use disposable services on loopback.

- After a lost acknowledgment and a two-way interruption, the clients converged in 40.13 seconds with no duplicate edits. A separate demotion during disconnection preserved a rescue copy.
- When the active relay lost contact with Redis, it stopped after 10.35 seconds. The standby was ready 15.97 seconds after the cut.
- When PostgreSQL traffic stopped, the relay withheld acknowledgment and stopped after 10.19 seconds. After the abandoned database session expired, a replacement recovered the acknowledged state and participant identity.

These timings include watchdog and retry delays on one Windows machine. Multi-host routing, database replication failures and WAN behavior remain untested.
