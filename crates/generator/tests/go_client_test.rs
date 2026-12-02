//! The gate that holds `server/ops/ops.go` to the generator
//! (`generator::go_client::unedited`), and its broken fixture: a hand
//! edit fails, so `gen-manifest --ops` stops instead of writing over it.

use generator::go_client;

#[test]
fn the_written_client_passes_and_a_hand_edit_fails() {
    let written = go_client::file(&[]);
    go_client::unedited(&written).expect("the generator's own file");

    let edited = written.replacen("package ops", "package ops // edited", 1);
    let refused = go_client::unedited(&edited).expect_err("a hand edit");
    assert!(refused.contains("edited by hand"), "{refused}");

    let unmarked = written.lines().skip(2).collect::<Vec<_>>().join("\n");
    assert!(go_client::unedited(&unmarked).is_err(), "a file without the generator's lines");
}
