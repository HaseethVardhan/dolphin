import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { approvalLabelsOf, toAgentStep, workLabelOf } from '@/lib/chat/labels';
import type { AgentStep, Approval } from '@/lib/chat/types';

const label = (tool: string, status: AgentStep['status'], subject: string | null) =>
  toAgentStep({ id: '0', tool, status, subject, at: 0 }).label;

describe('toAgentStep', () => {
  it('says what is searched for and which sites are read', () => {
    assert.equal(label('searchWeb', 'running', 'weather in Pune'), 'Searching the web for “weather in Pune”');
    assert.equal(label('searchWeb', 'done', null), 'Searched the web');
    assert.equal(label('readWebPages', 'running', 'bbc.com and 2 more'), 'Reading bbc.com and 2 more');
    assert.equal(label('readWebPages', 'failed', null), 'Could not read a web page');
  });

  it('has words for a tool it does not know', () => {
    assert.equal(label('newTool', 'done', 'x'), 'Used a tool');
  });

  it('labels Google Maps tools', () => {
    assert.equal(label('maps_text_search', 'running', 'biryani in Vizag'), 'Searching Maps for “biryani in Vizag”');
    assert.equal(label('maps_get_route', 'done', 'A to B'), 'Checked route A to B');
    assert.equal(label('maps_nearby_search', 'failed', 'cafe'), 'Could not find nearby places');
  });

  it('says in plain words what is done in the connected apps', () => {
    const cases: [string, AgentStep['status'], string | null, string][] = [
      ['github_find_repositories', 'running', 'dolphin', 'Searching GitHub for “dolphin”'],
      ['github_create_issue', 'done', 'Fix bug', 'Created the issue “Fix bug”'],
      ['github_get_issue', 'done', null, 'Read a GitHub issue'],
      ['github_merge_pull_request', 'done', 'octo/app', 'Merged the pull request in octo/app'],
      ['github_download_job_logs', 'failed', null, 'Could not read the log of a job'],
      ['linkedin_create_post', 'running', 'Hello', 'Publishing the LinkedIn post “Hello”'],
      ['linkedin_create_article_share', 'done', 'Launch', 'Shared “Launch” on LinkedIn'],
      ['linkedin_delete_comment', 'failed', null, 'Could not delete the LinkedIn comment'],
      ['sheets_upsert_rows', 'running', null, 'Updating rows'],
      ['docs_create_document_markdown', 'done', 'Plan', 'Created “Plan”'],
      ['drive_trash_file', 'declined', null, 'Did not move the file to the trash'],
      ['delete_event', 'running', null, 'Deleting the event'],
      ['update_reminder', 'done', 'marking done', 'Marked a reminder as done'],
    ];
    for (const [tool, status, subject, words] of cases) assert.equal(label(tool, status, subject), words);
  });

  it('still knows the tools that are only in old messages', () => {
    for (const tool of ['update_event', 'drive_upload_file', 'linkedin_upload_image', 'sheets_list_drive_changes']) {
      assert.notEqual(label(tool, 'done', null), 'Used a tool');
    }
  });
});

it('says in one line what goes on, however much it is', () => {
  const work = (title: string) => ({ id: title, title });
  assert.equal(workLabelOf([]), null);
  assert.equal(workLabelOf([work('Finding treks')]), 'Finding treks');
  assert.equal(workLabelOf([work('Finding treks'), work('Comparing phones')]), 'Working on 2 things');
});

it('says what came of something that was asked, and what the user said', () => {
  const said = (change: Partial<Approval>) =>
    Object.values(
      approvalLabelsOf({ tool: 'send_mail', subject: 'priya@example.com', status: 'approved', outcome: 'done', isAlways: false, scope: 'Send mail', ...change } as Approval),
    );
  assert.deepEqual(said({}), ['Sent mail to priya@example.com', 'Approved']);
  assert.deepEqual(said({ outcome: 'running', isAlways: true }), ['Send mail', 'Always approved']);
  assert.deepEqual(said({ status: 'declined', outcome: null }), ['Mail to priya@example.com was not sent', 'Declined']);
  assert.deepEqual(said({ status: 'expired', outcome: null, tool: 'delete_event', subject: null }), ['Did not delete the event', 'Expired']);
  assert.equal(label('send_mail', 'waiting', 'x'), 'Waiting for your approval');
});

it('sends the user to look when nobody knows whether it was done, or only a part was', () => {
  const event = { tool: 'create_event', subject: 'Dentist', app: { name: 'Google Calendar' }, status: 'approved', isAlways: false, scope: null };
  const what = (change: Partial<Approval>) => approvalLabelsOf({ ...event, ...change } as Approval).what;
  assert.equal(what({ outcome: 'failed' }), 'Could not create “Dentist”');
  assert.equal(what({ outcome: 'failed', remark: 'unknown' }), 'Not confirmed. Look in Google Calendar');
  assert.equal(what({ outcome: 'done', remark: 'partly' }), 'Only partly done. Look in Google Calendar');
});
