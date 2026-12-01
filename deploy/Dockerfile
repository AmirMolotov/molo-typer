FROM rust:1.88-alpine AS build
RUN apk add --no-cache musl-dev
WORKDIR /src
COPY Cargo.toml Cargo.lock build.rs ./
COPY src/main.rs src/main.rs
COPY race-server race-server
RUN CARGO_PROFILE_RELEASE_STRIP=true cargo build --locked --release -p molo-typer-race-server \
    && cp target/release/molo-typer-race-server /molo-typer-race-server-linux-x64

FROM scratch
COPY --from=build /molo-typer-race-server-linux-x64 /
USER 65532:65532
ENTRYPOINT ["/molo-typer-race-server-linux-x64"]
