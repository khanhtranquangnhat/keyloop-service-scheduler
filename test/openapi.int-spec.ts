import { readFileSync } from 'fs';
import { join } from 'path';
import { buildOpenApiDocument } from '../src/app.setup';
import { createTestApp, TestApp } from './support/test-app';

/** docs/api/openapi.json is generated from code; this fails when someone forgets `npm run openapi`. */
describe('published API contract', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  it('docs/api/openapi.json matches the contract generated from the code', () => {
    const published = JSON.parse(readFileSync(join(__dirname, '..', 'docs', 'api', 'openapi.json'), 'utf8'));
    const generated = JSON.parse(JSON.stringify(buildOpenApiDocument(t.app)));
    expect(published).toEqual(generated);
  });
});
