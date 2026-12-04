/** A service error whose message is safe to show in a tool result. */
export class RaceServiceError extends Error {}

export function raceServiceErrorMessage(error:unknown,fallback:string){
 return error instanceof RaceServiceError?error.message:fallback;
}
