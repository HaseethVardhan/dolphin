import type { MailHead } from "../../agent-core/tools/mail-access.ts";
import { type CardContext, type Description, type Input, listOf, lookAlikes, nameIn, notNamed, people, plain, textOf } from "./values.ts";

/** What goes there is hard to miss again, so the address stands behind the name, which anybody can choose. */
const AWAY = ["trash", "mark_spam"];

export function describeMail(tool: string, input: Input, { mail }: CardContext): Description {
  if (tool === "organize_mail") return describeTidying(input, mail?.mails ?? []);
  const { to = listOf(input.to) as string[], cc = [], bcc = [], strangers = [] } = mail ?? {};
  const [forwarded] = mail?.mails ?? [];
  const isNew = tool === "reply_mail" ? `You have not written to ${strangers.join(" or ")} before, so check the address.` : notNamed(strangers);
  return {
    details: [
      people("To", to),
      people("Cc", cc),
      people("Bcc", bcc),
      { label: "Mail", value: forwarded ? named(forwarded) : null },
      { label: "Files", value: forwarded?.files.map(plain).join(", ") ?? null },
      { label: "Subject", value: textOf(input.subject) ?? mail?.subject ?? null },
    ],
    text: mail?.text ?? textOf(input.body),
    hint: forwarded && forwarded.files.length > 0 ? "Its files go along." : null,
    warnings: [strangers.length > 0 && isNew, ...lookAlikes([...to, ...cc, ...bcc])],
    ...(mail?.version && { pins: { draft: mail.version } }),
  };
}

function describeTidying({ change, label }: Input, mails: (MailHead | null)[]): Description {
  const isAway = AWAY.includes(String(change));
  const lines = mails.map((mail) => (mail ? named(mail, isAway) : "One that could not be looked up"));
  return {
    details: [
      { label: "Label", value: textOf(label) },
      { label: mails.length === 1 ? "Mail" : `${mails.length} mails`, value: lines.join("\n"), isWhole: true },
    ],
    hint: change === "trash" ? "Gmail keeps it in the trash for 30 days." : null,
  };
}

function named({ from, subject }: MailHead, withAddress = false): string {
  const who = withAddress ? plain(from) : nameIn(plain(from));
  return [who, textOf(plain(subject))].filter(Boolean).join(": ") || "A mail";
}
