/*
 * preloaded into the server under test: answers for google's token endpoint
 *
 * the sign-in code is the user's profile, as base64 json.  see accounts.spec.ts.
 */
const real_fetch = globalThis.fetch;

const encode = o => Buffer.from(JSON.stringify(o)).toString('base64url');

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.href !== 'https://oauth2.googleapis.com/token') {
    return real_fetch(input, init);
  }
  const body = input instanceof Request ? await input.text() : String(init.body);
  const code = new URLSearchParams(body).get('code');
  const now = Math.floor(Date.now() / 1000);

  return Response.json({
    access_token: 'fake',
    token_type: 'Bearer',
    expires_in: 3600,
    id_token: [
      encode({alg: 'RS256', typ: 'JWT'}),
      encode({
        iss: 'https://accounts.google.com',
        aud: 'fake-id',
        iat: now,
        exp: now + 3600,
        email_verified: true,
        ...JSON.parse(Buffer.from(code, 'base64url').toString()),
      }),
      'fake',
    ].join('.'),
  });
};
