// Just enough of Deno's global for `npm run check:functions` to type-check in Node.
declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): unknown;
};
