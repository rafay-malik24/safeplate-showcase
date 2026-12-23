/**
 * DataProvider: the app's data context = TanStack Query (one client per app) + the session.
 * Queries: fresh for 5 minutes (results change once per data release), one retry for network / 5xx failures,
 * none for 4xx (a 404 or 401 is an answer), no refetch on window focus in dev.
 * Signed out is a state, not an error: GET /auth/me's 401 reads as "no user" (useMe), user-only queries stay idle
 * until someone signs in, and a 401 from any signed-in-only request or mutation (an expired session) signs the
 * app out instead of showing an error screen.
 */
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { isApiError, isUnauthorized } from "./api";
import { onUnauthorized } from "./hooks";
import { SessionProvider } from "./session";

const DEV = !!(import.meta as { env?: { DEV?: boolean } }).env?.DEV;

export function createQueryClient() {
  const expired = (e: unknown) => { if (isUnauthorized(e)) onUnauthorized(client); };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (e, q) => { if (q.queryKey[1] === "me") expired(e); } }),
    mutationCache: new MutationCache({ onError: (e) => expired(e) }),
    defaultOptions: {
      queries: {
        staleTime: 5 * 60_000,
        gcTime: 30 * 60_000,
        retry: (failures, error) => failures < 1 && !(isApiError(error) && error.status >= 400 && error.status < 500),
        refetchOnWindowFocus: !DEV,
      },
      mutations: { retry: 0 },
    },
  });
  return client;
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);
  return (
    <QueryClientProvider client={client}>
      <SessionProvider>{children}</SessionProvider>
    </QueryClientProvider>
  );
}
