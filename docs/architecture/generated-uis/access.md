# access

`access` (`src/uis/access/`) is a demo of the access policy's editor. It
holds one policy document in the page: an empty one, or a file the
person opens. Each change is cap-authz's `put_rule` or `remove_rule`
over the whole document, and the page adopts the answer whole. The
check (`validate`) and each role's permissions (`by_role`) are its
declared answers over that document. It saves the canonical bytes that
`validate` answers, so a saved file is one the server's check stores
unchanged. Save is off while the check has an issue.

It reads nothing from the server and writes nothing to it, so it
declares no inputs and has no failure table. A server route that serves
the policy to a caller with `admin` on `policy`, and the write through
`POST /pointers/policy`, are not built. `validate` is asked with no
targets, so it judges no rule's targets against a deployment.
