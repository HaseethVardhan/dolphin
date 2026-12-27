import { asInput, type CardContext, type Description, find, type Input, listOf, lookUp, textOf } from "./values.ts";

const AUDIENCES: Record<string, string> = { PUBLIC: "Anyone", CONNECTIONS: "Your connections", LOGGED_IN: "Everyone on LinkedIn" };

export async function describePost(tool: string, input: Input, { plugins }: CardContext): Promise<Description> {
  const wordsOf = async (urn: string | null) => urn && find(await lookUp(plugins.linkedin?.getPostContent({ post_id: urn })), "commentary");
  const linkTo = (urn: string | null) => urn && `https://www.linkedin.com/feed/update/${urn}`;

  if (tool === "linkedin_delete_post") {
    const urn = urnOf(textOf(input.share_id));
    return {
      details: [{ label: "Post", value: linkTo(urn) }],
      text: (await wordsOf(urn)) ?? "Its words could not be looked up. Open the post to see which one it is.",
      warnings: ["This cannot be taken back."],
    };
  }
  if (tool === "linkedin_delete_comment") {
    const urn = textOf(input.entity_urn);
    return {
      details: [{ label: "Under", value: (await wordsOf(urn)) ?? linkTo(urn) }, { label: "Comment", value: `Number ${textOf(input.comment_id)}` }, asCompany(input.actor)],
      warnings: ["Dolphin cannot read comments, so look at it before you delete it. This cannot be taken back."],
    };
  }

  const share = asInput(asInput(input.specificContent)["com.linkedin.ugc.ShareContent"]);
  const [media] = listOf(share.media).map(asInput);
  const visibility = textOf(input.visibility) ?? textOf(Object.values(asInput(input.visibility))[0]) ?? "PUBLIC";
  const [reshared, commented] = [textOf(asInput(input.reshareContext).parent), textOf(input.object)];
  const isUpload = tool === "linkedin_upload_video";
  return {
    details: [
      asCompany(input.author ?? input.actor),
      { label: "Seen by", value: isUpload || commented ? null : (AUDIENCES[visibility] ?? visibility) },
      { label: "Under", value: commented && ((await wordsOf(commented)) ?? linkTo(commented)) },
      { label: "Answers", value: textOf(input.parent_comment) && "Another comment there" },
      { label: "Reshares", value: reshared && ((await wordsOf(reshared)) ?? linkTo(reshared)) },
      { label: isUpload ? "From" : "Link", value: textOf(media?.originalUrl) ?? textOf(input.video_url), isWhole: true },
      { label: "Video", value: textOf(input.video_urn) && "The one that was uploaded" },
      { label: "Title", value: textOf(input.title) ?? textOf(asInput(media?.title).text) },
      { label: "About it", value: textOf(asInput(media?.description).text) },
    ],
    text: textOf(input.commentary) ?? textOf(asInput(share.shareCommentary).text) ?? textOf(asInput(input.message).text),
    hint: isUpload ? "LinkedIn opens this address. Nobody sees it before you publish a post with it." : null,
  };
}

function asCompany(author: unknown) {
  return { label: "As", value: textOf(author)?.startsWith("urn:li:organization") ? "Your company page" : null };
}

/** The tool also takes the bare number of a post. */
function urnOf(id: string | null): string | null {
  return id && (/^\d+$/.test(id) ? `urn:li:share:${id}` : id);
}
