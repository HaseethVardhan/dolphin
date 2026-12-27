import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { toAgentStep, workLabelOf } from '@/lib/chat/labels';

const label = (tool: string, status: 'running' | 'done' | 'failed', subject: string | null) =>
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

  it('labels GitHub tools', () => {
    assert.equal(label('github_find_repositories', 'running', 'dolphin'), 'Searching GitHub for “dolphin”');
    assert.equal(label('github_create_issue', 'done', 'Fix bug'), 'Created issue “Fix bug”');
    assert.equal(label('github_merge_pull_request', 'done', 'octo/app'), 'Merged PR in octo/app');
    assert.equal(label('github_download_job_logs', 'failed', 'octo/app'), 'Could not read workflow job logs');
  });

  it('labels LinkedIn tools', () => {
    assert.equal(label('linkedin_create_post', 'running', 'Hello'), 'Publishing LinkedIn post “Hello”');
    assert.equal(label('linkedin_create_article_share', 'done', 'Launch'), 'Shared “Launch” on LinkedIn');
    assert.equal(label('linkedin_get_network_size', 'done', '987654'), 'Checked follower count for 987654');
    assert.equal(label('linkedin_delete_comment', 'failed', null), 'Could not delete LinkedIn comment');
  });
});

it('says in one line what goes on, however much it is', () => {
  const work = (title: string) => ({ id: title, title });
  assert.equal(workLabelOf([]), null);
  assert.equal(workLabelOf([work('Finding treks')]), 'Finding treks');
  assert.equal(workLabelOf([work('Finding treks'), work('Comparing phones')]), 'Working on 2 things');
});
