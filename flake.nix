{
  description = "shitwise – web app (Vite + react-native-web) and SQLite server";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = { self, nixpkgs, flake-utils }:
    {
      # services.shitwise, see nix/module.nix
      nixosModules.default = import ./nix/module.nix self;
      nixosModules.shitwise = self.nixosModules.default;
    }
    // flake-utils.lib.eachDefaultSystem (system:
      let
        pkgs = nixpkgs.legacyPackages.${system};
        # Current LTS from nixpkgs (tracks upstream support windows).
        nodejs = pkgs.nodejs;

        # Runs the Vite dev server from the current checkout so that the
        # (git-ignored) .env is picked up. With the SQLite backend (the
        # default without Supabase keys) it also starts the Shitwise server.
        # Usage: nix run . [-- <extra vite args>]
        web = pkgs.writeShellApplication {
          name = "shitwise-web";
          runtimeInputs = [ nodejs pkgs.coreutils pkgs.gnugrep ];
          text = ''
            if [ ! -f package.json ] || ! grep -q '"name": "shitwise"' package.json; then
              echo "error: run this from the shitwise repository root" >&2
              exit 1
            fi

            # Install dependencies when missing or when the lockfile changed.
            if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
              echo "Installing npm dependencies..."
              npm ci --legacy-peer-deps
            fi
            if [ ! -d server/node_modules ] || [ server/package-lock.json -nt server/node_modules/.package-lock.json ]; then
              echo "Installing server dependencies..."
              npm ci --prefix server
            fi

            # Value of a variable from the environment, else from .env / .env.local.
            setting() {
              local value="''${!1:-}"
              if [ -z "$value" ]; then
                value="$(grep -hE "^$1=" .env .env.local 2>/dev/null | tail -n 1 | cut -d= -f2- || true)"
              fi
              printf '%s' "$value"
            }

            # Same rule as src/backendConfig.ts: SQLite unless Supabase is
            # configured and not overridden by VITE_BACKEND=sqlite.
            backend="$(setting VITE_BACKEND)"
            if [ "$backend" = sqlite ] || [ "$backend" = server ] || [ -z "$(setting VITE_SUPABASE_URL)" ]; then
              # Generate a password once and keep it in the (git-ignored) .env.
              if [ -z "$(setting SHITWISE_TRIP_CREATION_PASSWORD)" ]; then
                generated="dev-$(od -An -N9 -tx1 /dev/urandom | tr -d ' \n')"
                printf '\nSHITWISE_TRIP_CREATION_PASSWORD=%s\n' "$generated" >> .env
                echo "Generated a trip creation password and saved it to .env"
              fi
              SHITWISE_TRIP_CREATION_PASSWORD="$(setting SHITWISE_TRIP_CREATION_PASSWORD)"
              export SHITWISE_TRIP_CREATION_PASSWORD
              echo "Trip creation password: $SHITWISE_TRIP_CREATION_PASSWORD"
              echo "Starting the Shitwise server (SQLite backend) on :8787..."
              # node directly (not via npm) so the trap below stops the right process.
              node --env-file-if-exists=.env --disable-warning=MODULE_TYPELESS_PACKAGE_JSON server/index.ts &
              server_pid=$!
              trap 'kill "$server_pid" 2>/dev/null || true' EXIT INT TERM
              # An old server still holding the port would keep answering
              # with its old settings, so refuse to continue instead.
              sleep 1
              if ! kill -0 "$server_pid" 2>/dev/null; then
                echo "error: the Shitwise server did not start (is another one still running on port ''${PORT:-8787}?)" >&2
                exit 1
              fi
            else
              echo "Using Supabase ($(setting VITE_SUPABASE_URL))."
            fi

            # Keep the lines above visible (Vite clears the terminal by default).
            npm run web -- --host --strictPort --clearScreen false "$@"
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
            if [ ! -d server/node_modules ] || [ server/package-lock.json -nt server/node_modules/.package-lock.json ]; then
              echo "Installing server dependencies..."
              npm ci --prefix server
            fi

            if [ ! -f dist/index.html ]; then
              echo "Building the web app..."
              VITE_BACKEND="''${VITE_BACKEND:-sqlite}" npm run build:web
            fi

            exec npm run server
          '';
        };

        # Deployable build (PWA + server), used by the NixOS module.
        shitwise = pkgs.callPackage ./nix/package.nix { inherit nodejs; };
      in
      {
        packages.default = web;
        packages.server = server;
        packages.shitwise = shitwise;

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
