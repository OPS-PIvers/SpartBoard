export interface MailContent {
  subject: string;
  text: string;
  html: string;
}

export interface MailDoc {
  to: string[];
  from?: string;
  replyTo?: string;
  message: MailContent;
}
