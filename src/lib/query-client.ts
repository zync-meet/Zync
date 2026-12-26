import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./api-request";

const DAY = 24 * 60 * 60 * 1000;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: 7 * DAY,
      staleTime: DAY,
      refetchOnWindowFocus: false,
      // Runs without internet too. The request then fails and a copy or an error is shown, instead of "loading" forever.
      networkMode: 'always',
      // An answer such as "not allowed" does not change by asking again.
      retry: (failures, error) => failures < 2 && !(error instanceof ApiError && error.status < 500),
    },
    mutations: { networkMode: 'always' },
  },
});
