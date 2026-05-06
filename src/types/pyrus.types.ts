export interface PyrusPerson {
  id?: number;
  name?: string;
  full_name?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  type?: 'user' | 'role' | 'bot' | string;
}

export interface PyrusRole {
  id?: number;
  name?: string;
  title?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  type?: 'user' | 'role' | 'bot' | string;
}

export interface PyrusAttachment {
  id?: number | string;
  name?: string;
  filename?: string;
  file_name?: string;
  url?: string;
  link?: string;
  download_url?: string;
}

export interface PyrusField {
  id?: number | string;
  name?: string;
  title?: string;
  value?: unknown;
  type?: string;
}

export interface PyrusComment {
  id: number | string;
  text?: string;
  body?: string;
  formatted_text?: string;
  create_date?: string;
  created_at?: string;
  author?: PyrusPerson;
  attachments?: PyrusAttachment[];
  event_type?: string;
  type?: string;
  payload?: unknown;
  action?: 'finished' | 'reopened' | string;
  approval_choice?: 'approved' | 'rejected' | 'acknowledged' | 'revoked' | string;
  reassigned_to?: PyrusPerson;
  subscribers_added?: PyrusPerson[];
  subscribers_removed?: PyrusPerson[];
  participants_added?: PyrusPerson[];
  participants_removed?: PyrusPerson[];
  due_date?: string;
  scheduled_date?: string;
  field_updates?: PyrusField[];
  channel?: { type?: string; name?: string };
  comment_as_roles?: PyrusRole[];
}

export interface PyrusTask {
  id: number;
  subject?: string;
  text?: string;
  description?: string;
  form_id?: number;
  form_name?: string;
  status?: string;
  is_closed?: boolean;
  closed?: boolean;
  create_date?: string;
  created_at?: string;
  last_modified_date?: string;
  modified_at?: string;
  author?: PyrusPerson | PyrusRole;
  creator?: PyrusPerson | PyrusRole;
  responsible?: PyrusPerson | PyrusRole;
  assignee?: PyrusPerson | PyrusRole;
  assigned_to?: PyrusPerson | PyrusRole;
  subscribers?: Array<{ person?: PyrusPerson | PyrusRole } | PyrusPerson | PyrusRole>;
  participants?: Array<PyrusPerson | PyrusRole>;
  approvals?: Array<Array<{ person?: PyrusPerson | PyrusRole } | PyrusPerson | PyrusRole>>;
  fields?: PyrusField[];
  comments?: PyrusComment[];
  attachments?: PyrusAttachment[];
  raw?: unknown;
}

export interface PyrusTaskListResponse {
  tasks: PyrusTask[];
  cursor?: string;
  hasMore: boolean;
}

export interface NormalizedPyrusTask {
  id: number;
  subject: string;
  formId: number | null;
  formName: string | null;
  status: string | null;
  isClosed: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  createdByName: string | null;
  createdByUserId: number | null;
  createdByRoleId: number | null;
  assignedToName: string | null;
  assignedUserId: number | null;
  assignedRoleId: number | null;
  relatedUserIds: number[];
  relatedRoleIds: number[];
  description: string | null;
  fields: PyrusField[];
  comments: PyrusComment[];
  attachments: PyrusAttachment[];
  link: string;
  raw?: unknown;
}
