# Windows releases

For every completed project change, update the package version in `Cargo.toml` and `Cargo.lock` together. Run `cargo test --locked` and `cargo build --release --locked`, then verify that `target/release/molo-typer.exe` exists.

Commit the project changes and push the commit to GitHub. Publish a GitHub Release from that commit with a tag matching the package version. Upload the `.exe` and the Windows release ZIP, then verify that the tag points to the pushed commit and both files are available on the release.

Keep only the current Molo Typer build and release artifacts locally. After verifying the new release, remove superseded local executables, release archives, and build copies. Preserve the song library, song bundles, and source history.
