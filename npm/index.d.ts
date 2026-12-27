/** Where Lovablood's installer puts its command. */
export const command: string
/** Whether Lovablood is installed on this computer. */
export function installed(): boolean
/** All tools and what they do, as text. Lovablood has to be running. */
export function tools(): Promise<string>
/** Uses one tool and gives its answer as text. Rejects with Lovablood's own words when the tool failed. */
export function use(tool: string, input?: Record<string, unknown>): Promise<string>
