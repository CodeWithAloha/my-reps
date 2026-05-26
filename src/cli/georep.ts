#!/usr/bin/env node
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lookupRepresentatives } from "../core/lookup";
import { cliExitCodeForError } from "../core/errorMapping";
import { createOpenStatesSourceFromEnv } from "../core/openStatesSource";
import { getSchemaEnvelope, renderSchemaMarkdown } from "../core/schema";
import { getSourceStatusEnvelope, renderSourceStatusMarkdown } from "../core/sourceStatus";
import type { RepresentativeSource } from "../core/types";

type ParsedArgs = {
  command?: string;
  address?: unknown;
  lat?: unknown;
  lon?: unknown;
  mock: boolean;
  pretty: boolean;
};

type CliWriter = {
  write(text: string): unknown;
};

type CliRunOptions = {
  stdout?: CliWriter;
  stderr?: CliWriter;
  env?: Record<string, string | undefined>;
  cwd?: string;
  representativeSource?: RepresentativeSource;
};

export async function runGeorepCli(argv: string[], options: CliRunOptions = {}): Promise<number> {
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const args = parseArgs(argv);

  if (args.command === "schema") {
    const envelope = getSchemaEnvelope();
    stdout.write(args.pretty ? renderSchemaMarkdown(envelope.data!) : `${JSON.stringify(envelope)}\n`);
    return 0;
  }

  if (args.command === "source-status") {
    const envelope = getSourceStatusEnvelope({
      env: options.env ?? process.env,
      envFileText: readLocalDotEnv(options.cwd)
    });
    stdout.write(args.pretty ? renderSourceStatusMarkdown(envelope.data!) : `${JSON.stringify(envelope)}\n`);
    return 0;
  }

  if (args.command !== "lookup") {
    stderr.write("Usage: georep lookup --address <address> [--mock]\n");
    stderr.write("       georep lookup --lat <lat> --lon <lon> [--mock]\n");
    stderr.write("       georep schema [--pretty]\n");
    stderr.write("       georep source-status [--pretty]\n");
    return 2;
  }

  const envelope = await lookupRepresentatives(args, {
    env: options.env,
    representativeSource:
      options.representativeSource ?? createOpenStatesSourceFromEnv(options.env ?? process.env)
  });
  stdout.write(`${JSON.stringify(envelope)}\n`);
  return envelope.meta.error?.code ? cliExitCodeForError(envelope.meta.error.code) : 0;
}

function parseArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = { command: argv[0], mock: false, pretty: false };

  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--mock") {
      parsed.mock = true;
    } else if (arg === "--pretty") {
      parsed.pretty = true;
    } else if (arg === "--address") {
      parsed.address = argv[index + 1];
      index += 1;
    } else if (arg === "--lat") {
      parsed.lat = argv[index + 1];
      index += 1;
    } else if (arg === "--lon") {
      parsed.lon = argv[index + 1];
      index += 1;
    }
  }

  return parsed;
}

function readLocalDotEnv(cwd = process.cwd()): string | null {
  try {
    return readFileSync(path.resolve(cwd, ".env"), "utf8");
  } catch {
    return null;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runGeorepCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch(() => {
      process.exitCode = 4;
    });
}
