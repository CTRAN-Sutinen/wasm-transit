// caps-run is the agents' front end on the one TypeScript host
// (docs/architecture/hosts.md). It runs the browser's engine core
// (web/src/core/), which pulls a module by its pinned hash, verifies the
// bytes, and runs ops in the sandbox (no imports), with a wall-clock guard
// that terminates the bus worker. This file is its manual and its entry;
// the code is in tools/caps-run/, TypeScript that Node runs as it is. Every default is chosen for an agent's context: an answer
// prints small, and each part left out names the reference that prints
// it (docs/architecture/registry.md).
//
// A human answers the same questions that an agent can, through the same
// calls. The registry record's op_docs are the tool descriptions, the
// worked examples are the few-shot examples, and the output hashes chain
// ops the way an agent's context does.
//
//   caps-run list                       a line for each capability
//   caps-run search <word>...           a line for each op that holds
//                                       every word
//   caps-run session [NAME]             the sessions in the store, or
//                                       what one session holds
//   caps-run replay NAME|FILE.json [--single] [--module CAP=FILE]...
//                                       replay a session's journal, or a
//                                       page's, and compare every output
//                                       hash
//   caps-run replay NAME|FILE.json --show
//                                       each call's op and request; runs
//                                       nothing
//   caps-run tools <capability>         a line for each op: its request
//                                       fields and its first sentence
//   caps-run tools <capability> <op> [<kind>]
//                                       one op in full, or one kind of a
//                                       tagged vocabulary, with each
//                                       document in the example omitted
//   caps-run kind [<tag>|<store kind>]  a kind's path through the code
//                                       (tools/kind-trace.mjs), or a line
//                                       for each kind
//   caps-run ui <id> [--input NAME=VALUE]... [--session NAME] [--upstream URL|DIR]
//          [--tz ZONE] [--full] [--print REF]...
//                                       run a UI's declared answers
//                                       (web/src/uis/<id>/ui.json, "answers")
//                                       as a session: one step for each node,
//                                       named by the node's id, so
//                                       `$groups.groups.0.id` reaches a node's
//                                       answer. VALUE is JSON, a result
//                                       reference (`$network`), or a string. A
//                                       node whose input is not given is
//                                       listed as skipped, with what it lacks
//   caps-run <capability> [--session NAME] [--upstream URL|DIR] [--full] [--print REF]...
//          [--tz ZONE] [--cap ID] [--as NAME] [--load [N:|KIND:]FILE]...
//          [--op '<json>|@FILE']... [--ask URL]... [--post URL REF]...
//          [--timeout MS]               run a session
//
// --full on any command prints the whole answer or the registry's JSON.
//
// --session NAME keeps the session across commands. Each result named
// with --as (which names the step after it) is saved in the session's
// store (.caps-sessions/NAME/, or $CAPS_RUN_SESSIONS/NAME/). A later
// command with the same --session reaches it as $name, without running
// its step again. Only --as names reach across commands. Save happens
// only when every step succeeds.
// The session also keeps a journal of every module call: hashes only,
// with each request's bytes stored once by hash (tools/caps-run/journal.ts).
// `replay NAME` runs it again on fresh instances and reports each
// output that differs. `--module CAP=FILE` replays CAP against a
// candidate module.
// Each command makes new module instances. A stored document registers
// itself the first time an op names its hash (below).
//
// --print REF prints only the value that a result reference names, after
// every step. --op NAME field=string field:=json spells a request without
// JSON. A field that the op does not have is refused before any module
// runs, by name (tools/caps-run/fields.ts). A step that answers an error prints a hint, and the command
// exits 1. --journal FILE.json|NAME registers a document that only a
// page's journal (or a session's) holds, from its load. --upstream reads
// the heads ($manifest, $edits, $network) and the blobs that ops name by
// hash from the server or an export folder, as a page reads them, and
// keeps a working copy of each (tools/caps-run/store.ts).
//
// Every run compares the registry's recorded source digest with the
// tree's and says on stderr when they differ. The registry runs the code
// that it was built from, not the code in the tree (`just caps`).
//
// --load [N:|KIND:]FILE sends the file's bytes on a bulk op. KIND names
// the kernel's load of a document kind (`--load feed:feed.zip`,
// `layer:jobs.geojson`, `rt:snapshot.pb`, `network:network.json.gz`,
// `streets:streets.json`). These are the registry's kernel_ops, in every
// module whose capabilities read the kind. N is the op code. The default
// codes count from 0 over the capability's own bulk ops (streets' import,
// rt's decode). Every module also answers the registry kernel ops:
// `--load 258:/dev/null` lists what it holds, `--load 257:keep.json`
// drops everything that `{"keep": [hash, …]}` does not name, and
// `--load 268:/dev/null` says what it links.
// --op invokes one JSON op and is repeatable. '@FILE' reads the JSON from
// a file. Steps run in command-line order, loads and ops alike, and
// results print as JSON, one per line, in that order.
//
// --ask URL asks an oracle at the URL that the deployment's manifest
// names, as a page does. An oracle is an external service whose answer is
// an input that the user could have given by hand (docs/architecture/
// web.md, "External services"): `--ask 'http://127.0.0.1:8788/
// autocomplete?text=peacehealth'` asks the local geocoder (`just geocoder`). Its JSON answer joins the session as a
// result (`$ask.features.0.geometry.coordinates.1`), so "the rider typed
// X and picked the first" chains into the ops.
//
// --post URL REF sends a session document to the deployment, as a page
// writes one, and joins its answer as a result ($post). REF is a result
// reference (below), or a JSON value whose references resolve inside it
// (`'{"id":"fall-2026"}'`), POSTed as JSON.
// `--post http://127.0.0.1:8080/plans '$apply.network'` publishes the
// pick that an `apply` answered (server/openapi.json, POST /plans). A
// refusal (4xx) is the step's error, carrying the server's answer.
//
// A session spans capabilities. --cap ID switches the capability that the
// following steps run against (each module is verified and instantiated
// once per session). Documents cross by reference:
// `"network":"$import.network"` hands the imported document to the next
// capability, the same bytes, with no file in between. Assert that the
// identities agree, as any host does.
//
// Result references: a string value that starts with "$" resolves
// against the session's prior results before the op runs, so nobody
// copies hashes between ops by hand:
//   $net.network_hash  the result named by `--as net` (names are the
//                      stable address and survive reordering)
//   $load.feed_hash    the last --load result ("load" op)
//   $ask.features      the last --ask result (the oracle's answer)
//   $post.plans_hash   the last --post result (the deployment's answer)
//   $manifest.network_hash  the --upstream's manifest; $edits and
//                      $network are its other heads
//   $import.network_hash  the last prior result tagged op:"import"
//   $1.feed_hash       the 1st result overall, in command-line order
// The rest of the reference is a dotted path into the result (numeric
// segments index arrays, `*` maps over each item, `{a,b}` keeps fields). A reference must be the whole string value.
// An unresolvable reference fails the session.
//
// The host owns the clock and reads it in the agency's zone, never the
// machine's. CAPS_RUN_NOW (an ISO time) pins the instant. The zone is --tz ZONE, or else the zone of the last
// network the session saw (its operators' zone, or an import's
// `timezone`). With no zone, $TODAY and $NOW_SECS fail.
//   $TODAY             the agency's service date, "YYYY-MM-DD"
//   $PREVIOUS_DAY      {from_secs, length_secs} of the previous service date
//                      at the same instant (a board's after-midnight trips)
//   $NOW_SECS          seconds from noon minus 12 h on that date (a
//                      number; the seconds fields are u32). This is
//                      web/src/clock.ts, the browser's own clock.
//
// A document that the module does not hold, named by a hash that the
// session holds, registers itself: the runner loads it through the kind's
// kernel load and runs the op again. The line lists it in `registered`.

import { main } from "./caps-run/main.ts";

// Set exitCode and do not call process.exit, because exiting before the
// event loop flushes stdout truncates results larger than the 64 KiB pipe
// buffer.
main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
