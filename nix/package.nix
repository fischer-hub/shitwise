{
  lib,
  buildNpmPackage,
  importNpmLock,
  nodejs,
  makeWrapper,
  # Public VAPID key compiled into the web app; empty disables reminders in the UI.
  webPushPublicKey ? "",
}:

let
  fs = lib.fileset;

  # Only what the build needs, so .env, node_modules, data/ etc. never end up
  # in the store and unrelated edits don't trigger rebuilds.
  src = fs.toSource {
    root = ../.;
    fileset = fs.unions [
      ../package.json
      ../package-lock.json
      ../index.html
      ../vite.config.ts
      ../tsconfig.json
      ../app.json
      ../public
      ../res # images imported by the web app (TripBrand)
      ../src
      (fs.difference ../server (
        fs.unions [
          (fs.maybeMissing ../server/node_modules)
          (fs.fileFilter (file: lib.hasSuffix ".test.ts" file.name) ../server)
        ]
      ))
    ];
  };

  # The server's own (small) dependencies: web-push for reminders.
  serverModules = importNpmLock.buildNodeModules {
    npmRoot = fs.toSource {
      root = ../server;
      fileset = fs.unions [
        ../server/package.json
        ../server/package-lock.json
      ];
    };
    inherit nodejs;
  };
in
buildNpmPackage {
  pname = "shitwise";
  version = "0.0.1";
  inherit src nodejs;

  npmDeps = importNpmLock { npmRoot = src; };
  npmConfigHook = importNpmLock.npmConfigHook;
  # react / react-dom peer ranges conflict upstream; install scripts (sharp,
  # native RN modules) are not needed to build the web app.
  npmFlags = [
    "--legacy-peer-deps"
    "--ignore-scripts"
  ];
  npmRebuildFlags = [ "--ignore-scripts" ];
  npmBuildScript = "build:web";

  env = {
    VITE_BACKEND = "sqlite";
    VITE_WEB_PUSH_PUBLIC_KEY = webPushPublicKey;
  };

  nativeBuildInputs = [ makeWrapper ];

  installPhase = ''
    runHook preInstall

    share=$out/share/shitwise
    mkdir -p $share/app/src/bills $share/app/src/trips $out/bin

    cp -r dist $share/www
    cp -r server $share/app/server
    rm -rf $share/app/server/node_modules
    ln -s ${serverModules}/node_modules $share/app/server/node_modules
    # Pure helpers shared with the web app.
    cp src/bills/split.ts $share/app/src/bills/
    cp src/trips/tripTime.ts $share/app/src/trips/
    echo '{"type": "module"}' > $share/app/package.json

    makeWrapper ${lib.getExe nodejs} $out/bin/shitwise-server \
      --add-flags "$share/app/server/index.ts" \
      --set-default SHITWISE_STATIC_DIR $share/www

    runHook postInstall
  '';

  meta = {
    description = "Shitwise: bathroom shittapointments, ratings and split bills (SQLite server + PWA)";
    mainProgram = "shitwise-server";
    platforms = lib.platforms.linux ++ lib.platforms.darwin;
  };
}
