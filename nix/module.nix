# NixOS module: services.shitwise runs the Shitwise server (SQLite backend),
# which also serves the web app. Put it behind a TLS reverse proxy.
self:
{
  config,
  lib,
  pkgs,
  ...
}:

let
  cfg = config.services.shitwise;
  inherit (lib)
    mkEnableOption
    mkIf
    mkOption
    optionalAttrs
    types
    ;
in
{
  options.services.shitwise = {
    enable = mkEnableOption "the Shitwise server (bathroom bookings, ratings and split bills on SQLite)";

    package = mkOption {
      type = types.package;
      default = self.packages.${pkgs.stdenv.hostPlatform.system}.shitwise.override {
        webPushPublicKey = cfg.webPush.publicKey;
      };
      defaultText = lib.literalExpression "shitwise.packages.\${system}.shitwise (with webPush.publicKey compiled in)";
      description = "Shitwise package to run.";
    };

    host = mkOption {
      type = types.str;
      default = "127.0.0.1";
      description = "Address to listen on. Keep the default when a reverse proxy runs on the same host.";
    };

    port = mkOption {
      type = types.port;
      default = 8787;
      description = "Port to listen on.";
    };

    openFirewall = mkOption {
      type = types.bool;
      default = false;
      description = "Open `port` in the firewall (only useful with a non-local `host`).";
    };

    environmentFile = mkOption {
      type = types.nullOr types.path;
      default = null;
      example = lib.literalExpression ''config.sops.secrets."shitwise.env".path'';
      description = ''
        File with secret settings, read by systemd and never copied to the Nix store:

        ```
        SHITWISE_TRIP_CREATION_PASSWORD=a-long-private-passphrase
        WEB_PUSH_PRIVATE_KEY=...   # only with webPush.publicKey
        ```

        Without SHITWISE_TRIP_CREATION_PASSWORD nobody can create trips.
      '';
    };

    corsOrigin = mkOption {
      type = types.nullOr types.str;
      default = null;
      example = "https://shitwise.example.com";
      description = "Only needed when the web app is served from a different origin than this server.";
    };

    webPush = {
      publicKey = mkOption {
        type = types.str;
        default = "";
        description = ''
          Public VAPID key (`npx web-push generate-vapid-keys`). Setting it enables
          reminders; the private key goes into `environmentFile` as WEB_PUSH_PRIVATE_KEY.
        '';
      };
      contact = mkOption {
        type = types.str;
        default = "";
        example = "mailto:admin@example.com";
        description = "Contact URI sent to push services (required with `publicKey`).";
      };
    };

    extraEnvironment = mkOption {
      type = types.attrsOf types.str;
      default = { };
      description = "Additional (non-secret) environment variables for the server.";
    };
  };

  config = mkIf cfg.enable {
    assertions = [
      {
        assertion = cfg.webPush.publicKey == "" || cfg.webPush.contact != "";
        message = "services.shitwise.webPush.contact is required when webPush.publicKey is set.";
      }
    ];

    warnings = lib.optional (cfg.environmentFile == null) ''
      services.shitwise.environmentFile is not set, so SHITWISE_TRIP_CREATION_PASSWORD is
      missing and nobody can create trips.
    '';

    systemd.services.shitwise = {
      description = "Shitwise server";
      wantedBy = [ "multi-user.target" ];
      wants = [ "network-online.target" ];
      after = [ "network-online.target" ];

      environment =
        {
          HOST = cfg.host;
          PORT = toString cfg.port;
          SHITWISE_DB = "/var/lib/shitwise/shitwise.db";
          NODE_ENV = "production";
        }
        // optionalAttrs (cfg.corsOrigin != null) { SHITWISE_CORS_ORIGIN = cfg.corsOrigin; }
        // optionalAttrs (cfg.webPush.publicKey != "") {
          WEB_PUSH_PUBLIC_KEY = cfg.webPush.publicKey;
          WEB_PUSH_CONTACT = cfg.webPush.contact;
        }
        // cfg.extraEnvironment;

      serviceConfig = {
        ExecStart = lib.getExe cfg.package;
        Restart = "on-failure";
        RestartSec = 5;

        DynamicUser = true;
        StateDirectory = "shitwise";
        StateDirectoryMode = "0700";
        UMask = "0077";
        EnvironmentFile = lib.optional (cfg.environmentFile != null) cfg.environmentFile;

        # Hardening. MemoryDenyWriteExecute stays off: V8's JIT needs W+X pages.
        CapabilityBoundingSet = "";
        AmbientCapabilities = "";
        NoNewPrivileges = true;
        ProtectSystem = "strict";
        ProtectHome = true;
        PrivateTmp = true;
        PrivateDevices = true;
        PrivateUsers = true;
        ProtectClock = true;
        ProtectHostname = true;
        ProtectKernelLogs = true;
        ProtectKernelModules = true;
        ProtectKernelTunables = true;
        ProtectControlGroups = true;
        ProtectProc = "invisible";
        ProcSubset = "pid";
        RestrictAddressFamilies = [
          "AF_INET"
          "AF_INET6"
          "AF_UNIX"
        ];
        RestrictNamespaces = true;
        RestrictRealtime = true;
        RestrictSUIDSGID = true;
        LockPersonality = true;
        RemoveIPC = true;
        SystemCallArchitectures = "native";
        SystemCallFilter = [
          "@system-service"
          "~@privileged"
          "~@resources"
        ];
      };
    };

    networking.firewall.allowedTCPPorts = mkIf cfg.openFirewall [ cfg.port ];
  };
}
