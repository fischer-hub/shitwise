{
  description = "shitwise – web app (Vite + react-native-web)";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = { self, nixpkgs, flake-utils }:
    flake-utils.lib.eachDefaultSystem (system:
      let
        pkgs = nixpkgs.legacyPackages.${system};
        # Current LTS from nixpkgs (tracks upstream support windows).
        nodejs = pkgs.nodejs;

        # Runs the Vite dev server from the current checkout so that the
        # (git-ignored) .env with the Supabase keys is picked up.
        # Usage: nix run . [-- <extra vite args>]
        web = pkgs.writeShellApplication {
          name = "shitwise-web";
          runtimeInputs = [ nodejs ];
          text = ''
            if [ ! -f package.json ] || ! grep -q '"name": "shitwise"' package.json; then
              echo "error: run this from the shitwise repository root" >&2
              exit 1
            fi

            if [ ! -f .env ]; then
              echo "warning: no .env found – copy .env.example to .env and fill in the Supabase keys" >&2
            fi

            # Install dependencies when missing or when the lockfile changed.
            if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
              echo "Installing npm dependencies..."
              npm ci --legacy-peer-deps
            fi

            exec npm run web -- --host "$@"
          '';
        };

        # Runs the Shitwise server (SQLite backend + built web app) from the
        # current checkout. Usage: nix run .#server
        # Secrets can come from SOPS: sops exec-env secrets/server.env 'nix run .#server'
        server = pkgs.writeShellApplication {
          name = "shitwise-server";
          runtimeInputs = [ nodejs ];
          text = ''
            if [ ! -f package.json ] || ! grep -q '"name": "shitwise"' package.json; then
              echo "error: run this from the shitwise repository root" >&2
              exit 1
            fi

            if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
              echo "Installing npm dependencies..."
              npm ci --legacy-peer-deps
            fi

            if [ ! -f dist/index.html ]; then
              echo "Building the web app..."
              VITE_BACKEND="''${VITE_BACKEND:-sqlite}" npm run build:web
            fi

            exec npm run server
          '';
        };
      in
      {
        packages.default = web;
        packages.server = server;

        apps.default = {
          type = "app";
          program = "${web}/bin/shitwise-web";
        };

        apps.server = {
          type = "app";
          program = "${server}/bin/shitwise-server";
        };

        devShells.default = pkgs.mkShell {
          packages = [ nodejs pkgs.sops pkgs.age pkgs.sqlite ];
        };
      });
}
