export interface ReportSection {
  id: string;
  title: string;
  pdfPage: number;
  docPage?: number;
  level: 0 | 1 | 2;
}

export interface AppliedRevision {
  id: string;
  pdfPage: number;
  title: string;
  description: string;
  appliedAt: string;
}

export interface UserNote {
  id: string;
  pdfPage: number;
  text: string;
  createdAt: string;
  resolved: boolean;
}
