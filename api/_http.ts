// The parts of Vercel's Node request and response helpers these functions use.
export interface ApiRequest { query: Partial<Record<string, string | string[]>> }
export interface ApiResponse {
  status(code: number): ApiResponse;
  setHeader(name: string, value: string): unknown;
  json(body: unknown): unknown;
}
