# Rayo SMS TypeScript SDK

Official TypeScript and JavaScript SDK for the Rayo SMS Gateway API.

> **Status: in development, not yet on npm.** The repository holds the project setup and the API's
> types, generated from its OpenAPI spec. The client comes next: sending SMS, scheduling one-off or
> recurring deliveries, managing schedules, checking the balance and delivery status, listing sent
> messages and credit orders, and verifying the signatures of delivery status callbacks. Until it
> is released, use the [PHP SDK](https://github.com/Rayo-SMS/rayo-sms-php-sdk) or the HTTP API
> directly.

## What it will be

- **One package for JavaScript and TypeScript.** Written in TypeScript and published as compiled
  JavaScript with its type definitions: no separate `@types` package.
- **ESM and CommonJS.** Both `import` and `require` work.
- **No runtime dependencies.** It uses the built-in `fetch` and Web Crypto, so it runs on Node.js 22
  or later, Bun, Deno and serverless or edge runtimes.
- **Types generated from the API's OpenAPI spec**, so the SDK cannot drift from the API.
- **Every brand.** You give the client the API base URL (`https://<base-url>`) of the brand you
  have an account with.

## Server-side only

The SDK authenticates with your account's API key, which acts as your whole account. Use it only on
a server or in a serverless function, and never ship the key to a browser or a mobile app.

## Installation

Once released:

```bash
npm install @rayo-sms/sdk
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Notable changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE)
