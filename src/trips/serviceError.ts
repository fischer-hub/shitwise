type ServiceError = {message?: unknown; code?: unknown; status?: number};

function paused(error: ServiceError | null) {
  return (
    String(error?.code ?? '').toUpperCase() === 'PROJECT_PAUSED' ||
    /project.{0,30}(?:paused|suspended)|(?:paused|suspended).{0,30}project/i.test(
      String(error?.message ?? ''),
    )
  );
}

export function unavailable(error: unknown) {
  const failure = error as ServiceError | null;
  const {status, code, message} = failure ?? {};
  return (
    paused(failure) ||
    status === 0 ||
    (typeof status === 'number' && status >= 500) ||
    /^(PGRST00[0-2]|08[A-Z0-9]{3}|57P0[123])$/i.test(String(code ?? '')) ||
    /failed to fetch|fetch failed|network(?:\s*error| request failed)|load failed|could not connect|connection refused|timed? out/i.test(
      String(message ?? ''),
    )
  );
}

export function errorMessage(error: unknown) {
  if (paused(error as ServiceError | null)) {
    return 'The booking service is paused. Try again after the project owner restores it.';
  }
  if (unavailable(error)) {
    return 'Shitwise can’t reach the booking service right now. Try again when it’s back.';
  }
  const message = (error as ServiceError | null)?.message;
  return typeof message === 'string' ? message : 'Please try again.';
}
