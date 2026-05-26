import { handleLookupRequest } from "../../src/api/lookup";

type Env = {
  GEOREP_MODE?: string;
  OPENSTATES_API_KEY?: string;
};

type PagesFunctionContext = {
  request: Request;
  env: Env;
};

export function onRequest({ request, env }: PagesFunctionContext): Promise<Response> {
  return handleLookupRequest(request, {
    env: {
      GEOREP_MODE: env.GEOREP_MODE ?? "mock",
      OPENSTATES_API_KEY: env.OPENSTATES_API_KEY
    }
  });
}
