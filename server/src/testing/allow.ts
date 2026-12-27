import assert from "node:assert/strict";

type Ask = (method: string, path: string, body?: object) => Promise<{ status: number; body: { connector: { actions: { id: string }[] } } }>;

/** Has the user allow everything in an app for good, for tests of what comes after that. */
export async function allowAll(ask: Ask, id: string, actions: { id: string }[]): Promise<void> {
  for (const { id: action } of actions) {
    const { status } = await ask("PATCH", `/connectors/${id}`, { alwaysApprove: { action, isOn: true } });
    assert.equal(status, 200);
  }
}
