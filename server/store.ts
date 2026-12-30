import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  ensureMysqlSchema,
  isMysqlConfigured,
  loadAllFromMysql,
  saveSettingsToMysql,
  syncActivityToMysql,
  syncCategoriesToMysql,
  syncDocumentsToMysql,
  syncFoldersToMysql,
  syncSessionsToMysql,
  syncUsersToMysql,
} from './mysqlStore.ts';
import { generateQuestionPaperPdf, type SamplePaperSpec } from './pdfGenerator.ts';
import type {
  ActivityLogRecord,
  AppSettings,
  CategoryRecord,
  DocKind,
  DocumentRecord,
  FolderRecord,
  PublicUser,
  SessionRecord,
  UserRecord,
  UserRole,
} from './types.ts';

export const ALL_ALLOWED_EXTENSIONS = [
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.csv', '.txt', '.md', '.rtf', '.json',
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg',
  '.zip',
];

export function inferDocKind(fileNameOrExt: string): DocKind {
  const ext = (fileNameOrExt.includes('.') ? path.extname(fileNameOrExt) : `.${fileNameOrExt}`).toLowerCase();
  if (ext === '.pdf') return 'pdf';
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(ext)) return 'image';
  if (['.doc', '.docx', '.rtf'].includes(ext)) return 'doc';
  if (['.xls', '.xlsx', '.csv'].includes(ext)) return 'sheet';
  if (['.ppt', '.pptx'].includes(ext)) return 'slide';
  if (['.txt', '.md', '.json'].includes(ext)) return 'text';
  if (ext === '.zip') return 'archive';
  return 'other';
}

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');

const FILES = {
  users: path.join(DATA_DIR, 'users.json'),
  documents: path.join(DATA_DIR, 'documents.json'),
  categories: path.join(DATA_DIR, 'categories.json'),
  folders: path.join(DATA_DIR, 'folders.json'),
  settings: path.join(DATA_DIR, 'settings.json'),
  activity: path.join(DATA_DIR, 'activity.json'),
  sessions: path.join(DATA_DIR, 'sessions.json'),
};

const DEFAULT_SETTINGS: AppSettings = {
  siteName: 'MyVault',
  institutionName: 'Private Personal Drive',
  allowSelfRegistration: true,
  requireAdminApproval: false,
  allowPublicBrowse: false,
  allowGuestDownload: false,
  maxFileSizeMB: 25,
  allowedExtensions: [...ALL_ALLOWED_EXTENSIONS],
  defaultVisibility: 'restricted',
};

// Ephemeral in-memory HMAC signing secret fallback (never written to disk or hardcoded)
const SIGNING_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const writeLocks = new Map<string, Promise<void>>();

function ensureDirectories(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function readJsonSync<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function atomicWriteJson<T>(filePath: string, data: T): Promise<void> {
  const prev = writeLocks.get(filePath) || Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  writeLocks.set(filePath, prev.then(() => next));

  await prev;
  try {
    ensureDirectories();
    const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const serialized = JSON.stringify(data, null, 2);
    await fs.promises.writeFile(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    await fs.promises.rename(tmpPath, filePath);
  } finally {
    release();
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function sanitizeUser(user: UserRecord): PublicUser {
  const { passwordHash: _ignored, ...rest } = user;
  return rest;
}

export function resolveUploadPath(storedFileName: string): string | null {
  if (!storedFileName || typeof storedFileName !== 'string') return null;
  const safeBase = path.basename(storedFileName);
  if (safeBase !== storedFileName || safeBase.includes('..')) return null;
  const resolved = path.resolve(UPLOADS_DIR, safeBase);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  return resolved;
}

export function createSignedFileSignature(docId: string, disposition: 'preview' | 'download', expiresMs: number): string {
  const payload = `${docId}:${disposition}:${expiresMs}`;
  return crypto.createHmac('sha256', SIGNING_SECRET).update(payload).digest('hex');
}

export function verifySignedFileSignature(
  docId: string,
  disposition: 'preview' | 'download',
  expParam: unknown,
  sigParam: unknown
): boolean {
  if (typeof expParam !== 'string' || typeof sigParam !== 'string') return false;
  const expNum = Number(expParam);
  if (!Number.isFinite(expNum) || Date.now() > expNum) return false;
  const expected = createSignedFileSignature(docId, disposition, expNum);
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(sigParam, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function sanitizeDownloadFilename(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_');
  return base.slice(0, 120) || 'question-paper.pdf';
}

export function getSeededPasscodeConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
}

export function verifyAdminEnvPasscode(candidate: string): boolean {
  const configured = process.env.ADMIN_PASSCODE;
  if (!configured || !configured.trim()) return false;
  const a = Buffer.from(configured, 'utf8');
  const b = Buffer.from(candidate, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Local File-System Database wrapper
class LocalJsonStore {
  users: UserRecord[] = [];
  documents: DocumentRecord[] = [];
  categories: CategoryRecord[] = [];
  folders: FolderRecord[] = [];
  settings: AppSettings = { ...DEFAULT_SETTINGS };
  activity: ActivityLogRecord[] = [];
  sessions: SessionRecord[] = [];
  private initialized = false;
  useMysql = false;

  private ensureDriveDefaults(): boolean {
    let changedFolders = false;
    let changedDocs = false;

    // Seed Drive folders from existing categories if folders are empty
    if (this.folders.length === 0 && this.categories.length > 0) {
      const now = new Date().toISOString();
      for (const c of this.categories) {
        this.folders.push({
          id: c.id,
          name: c.name,
          parentId: null,
          ownerId: 'system',
          ownerName: 'Archive Office',
          isStarred: false,
          isTrashed: false,
          trashedAt: null,
          createdAt: c.createdAt || now,
          updatedAt: c.createdAt || now,
        });
      }
      changedFolders = true;
    }

    for (const d of this.documents) {
      if (d.folderId === undefined) {
        d.folderId = d.categoryId && this.folders.some((f) => f.id === d.categoryId) ? d.categoryId : null;
        changedDocs = true;
      }
      if (!d.docKind) {
        d.docKind = inferDocKind(d.fileName);
        changedDocs = true;
      }
      if (d.isStarred === undefined) {
        d.isStarred = false;
        changedDocs = true;
      }
      if (d.isTrashed === undefined) {
        d.isTrashed = false;
        changedDocs = true;
      }
      if (d.trashedAt === undefined) {
        d.trashedAt = null;
        changedDocs = true;
      }
    }

    return changedFolders || changedDocs;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    ensureDirectories();

    if (isMysqlConfigured()) {
      await ensureMysqlSchema();
      const loaded = await loadAllFromMysql();
      this.users = loaded.users;
      this.documents = loaded.documents;
      this.categories = loaded.categories;
      this.folders = loaded.folders;
      this.settings = { ...DEFAULT_SETTINGS, ...(loaded.settings || {}) };
      this.activity = loaded.activity;
      this.sessions = loaded.sessions;
      this.useMysql = true;

      // Purge expired sessions
      const now = Date.now();
      this.sessions = this.sessions.filter((s) => new Date(s.expiresAt).getTime() > now);

      if (this.categories.length === 0) {
        this.seedInitialData(false);
        this.ensureDriveDefaults();
        await syncCategoriesToMysql(this.categories);
        await syncFoldersToMysql(this.folders);
        await syncDocumentsToMysql(this.documents);
        await syncActivityToMysql(this.activity);
      } else if (this.ensureDriveDefaults()) {
        await syncFoldersToMysql(this.folders);
        await syncDocumentsToMysql(this.documents);
      }
      if (!loaded.settings) {
        await saveSettingsToMysql(this.settings);
      }
      this.initialized = true;
      console.log('PaperVault storage mode: MySQL / MariaDB');
      return;
    }

    this.users = readJsonSync<UserRecord[]>(FILES.users, []);
    this.documents = readJsonSync<DocumentRecord[]>(FILES.documents, []);
    this.categories = readJsonSync<CategoryRecord[]>(FILES.categories, []);
    this.folders = readJsonSync<FolderRecord[]>(FILES.folders, []);
    this.settings = { ...DEFAULT_SETTINGS, ...readJsonSync<Partial<AppSettings>>(FILES.settings, {}) };
    this.activity = readJsonSync<ActivityLogRecord[]>(FILES.activity, []);
    this.sessions = readJsonSync<SessionRecord[]>(FILES.sessions, []);

    // Upgrade legacy school/public defaults to private personal Drive (login-only downloads)
    let settingsChanged = false;
    const legacySet = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.txt']);
    if (
      this.settings.allowedExtensions.length === 5 &&
      this.settings.allowedExtensions.every((e) => legacySet.has(e))
    ) {
      this.settings.allowedExtensions = [...ALL_ALLOWED_EXTENSIONS];
      settingsChanged = true;
    }
    if (
      this.settings.institutionName === 'Academic Examination Archive' ||
      this.settings.institutionName === 'My Drive & Document Archive'
    ) {
      this.settings.siteName = 'MyVault';
      this.settings.institutionName = 'Private Personal Drive';
      this.settings.allowPublicBrowse = false;
      this.settings.allowGuestDownload = false;
      this.settings.defaultVisibility = 'restricted';
      settingsChanged = true;
    }
    if (settingsChanged) {
      fs.writeFileSync(FILES.settings, JSON.stringify(this.settings, null, 2), { mode: 0o600 });
    }

    // Purge expired sessions on boot
    const now = Date.now();
    this.sessions = this.sessions.filter((s) => new Date(s.expiresAt).getTime() > now);

    // Seed initial categories & genuine PDF question papers ONLY on first run
    if (!fs.existsSync(FILES.categories) && this.categories.length === 0) {
      this.seedInitialData(true);
    }

    if (this.ensureDriveDefaults() || !fs.existsSync(FILES.folders)) {
      fs.writeFileSync(FILES.folders, JSON.stringify(this.folders, null, 2), { mode: 0o600 });
      fs.writeFileSync(FILES.documents, JSON.stringify(this.documents, null, 2), { mode: 0o600 });
    }

    // Ensure core JSON files always exist on disk
    if (!fs.existsSync(FILES.users)) fs.writeFileSync(FILES.users, JSON.stringify(this.users, null, 2), { mode: 0o600 });
    if (!fs.existsSync(FILES.settings)) fs.writeFileSync(FILES.settings, JSON.stringify(this.settings, null, 2), { mode: 0o600 });
    if (!fs.existsSync(FILES.sessions)) fs.writeFileSync(FILES.sessions, JSON.stringify(this.sessions, null, 2), { mode: 0o600 });
    if (!fs.existsSync(FILES.activity)) fs.writeFileSync(FILES.activity, JSON.stringify(this.activity, null, 2), { mode: 0o600 });

    this.initialized = true;
  }

  private seedInitialData(writeJsonFiles: boolean): void {
    const nowIso = new Date().toISOString();
    const cats: CategoryRecord[] = [
      { id: 'cat-cs', name: 'Computer Science', code: 'CS', description: 'Algorithms, systems, databases, networks, and software engineering.', createdAt: nowIso },
      { id: 'cat-math', name: 'Mathematics', code: 'MATH', description: 'Calculus, linear algebra, probability, and discrete structures.', createdAt: nowIso },
      { id: 'cat-phys', name: 'Physics', code: 'PHYS', description: 'Classical mechanics, electromagnetism, thermodynamics, and optics.', createdAt: nowIso },
      { id: 'cat-ee', name: 'Electrical Engineering', code: 'EE', description: 'Circuit theory, signals and systems, and digital electronics.', createdAt: nowIso },
      { id: 'cat-me', name: 'Mechanical Engineering', code: 'ME', description: 'Thermodynamics, fluid mechanics, and structural statics.', createdAt: nowIso },
      { id: 'cat-econ', name: 'Economics', code: 'ECON', description: 'Microeconomics, macroeconomics, and quantitative econometrics.', createdAt: nowIso },
    ];
    this.categories = cats;

    const specs: Array<{
      id: string;
      categoryId: string;
      examType: DocumentRecord['examType'];
      description: string;
      tags: string[];
      spec: SamplePaperSpec;
    }> = [
      {
        id: 'doc-cs301-2025',
        categoryId: 'cat-cs',
        examType: 'Final',
        description: 'Comprehensive final examination covering graph algorithms, dynamic programming, amortized analysis, and NP-completeness.',
        tags: ['algorithms', 'graphs', 'dynamic-programming', 'complexity'],
        spec: {
          institution: 'Academic Examination Archive',
          department: 'Department of Computer Science',
          examTitle: 'End-Semester Final Examination',
          courseCode: 'CS-301',
          subject: 'Design and Analysis of Algorithms',
          year: 2025,
          semester: 'Spring',
          duration: '3 Hours',
          maxMarks: 100,
          instructions: [
            'Answer ALL questions from Section A and any THREE questions from Section B.',
            'Show clear pseudocode, loop invariants, or recurrence relations wherever applicable.',
            'Use standard Big-O, Omega, and Theta asymptotic notation rigorously.',
            'No electronic calculators, phones, or external reference materials are permitted.',
          ],
          sections: [
            {
              heading: 'Section A — Short Analytical Questions',
              note: 'All five questions are compulsory. Each carries 6 marks.',
              questions: [
                { number: '1(a)', text: 'Solve the recurrence T(n) = 4T(n/2) + n^2 log n using an appropriate recursion-tree analysis or generalized Master Theorem.', marks: '[6]' },
                { number: '1(b)', text: 'Differentiate between Greedy Choice Property and Optimal Substructure with one concrete problem where greedy fails.', marks: '[6]' },
                { number: '1(c)', text: 'Prove that the maximum number of edges in a simple directed acyclic graph (DAG) with n vertices is n(n - 1)/2.', marks: '[6]' },
                { number: '1(d)', text: 'Explain the role of potential functions in amortized analysis using a dynamically resized array doubling its capacity.', marks: '[6]' },
                { number: '1(e)', text: 'State Cook-Levin theorem informally and outline how polynomial-time reduction establishes NP-completeness.', marks: '[6]' },
              ],
            },
            {
              heading: 'Section B — Long Design & Proof Questions',
              note: 'Attempt any THREE questions. Each carries 23 marks (or equivalent subdivision).',
              questions: [
                { number: '2.', text: 'Design a dynamic programming algorithm for the 0/1 Knapsack problem with capacity W and n items. Derive the recurrence, tabulate a worked example with n = 4 and W = 7, and prove time and space complexity.', marks: '[23]' },
                { number: '3.', text: 'Give Dijkstra single-source shortest path algorithm using a binary min-heap. Prove its correctness for non-negative edge weights and explain clearly why a single negative edge can invalidate the greedy invariant.', marks: '[23]' },
                { number: '4.', text: 'Construct a minimum spanning tree using Kruskal algorithm with Disjoint Set Union (path compression + union by rank) on a weighted connected graph of 7 vertices. Analyze its total running time.', marks: '[23]' },
                { number: '5.', text: 'Show that 3-SAT reduces in polynomial time to the Independent Set problem. Clearly specify the gadget construction for clauses and variable consistency edges and prove both directions of correctness.', marks: '[23]' },
              ],
            },
          ],
        },
      },
      {
        id: 'doc-math204-2025',
        categoryId: 'cat-math',
        examType: 'Midterm',
        description: 'Midterm assessment testing vector spaces, eigenvalues, diagonalization, and orthogonal projections.',
        tags: ['linear-algebra', 'eigenvalues', 'vector-spaces', 'matrices'],
        spec: {
          institution: 'Academic Examination Archive',
          department: 'Department of Mathematics',
          examTitle: 'Mid-Semester Examination',
          courseCode: 'MATH-204',
          subject: 'Linear Algebra and Applications',
          year: 2025,
          semester: 'Autumn',
          duration: '2 Hours',
          maxMarks: 60,
          instructions: [
            'All questions are compulsory unless explicitly stated otherwise.',
            'Justify every row reduction, determinant property, and theorem invocation.',
            'Leave final answers in exact fractional or radical form.',
          ],
          sections: [
            {
              heading: 'Section A — Foundations of Vector Spaces',
              questions: [
                { number: '1.', text: 'Determine whether the set W = {(a, b, c) in R^3 : 2a - b + 3c = 0} forms a subspace of R^3. If so, exhibit a basis and state its dimension.', marks: '[10]' },
                { number: '2.', text: 'Find the rank, nullity, and explicit bases for the column space and null space of matrix A = [[1, 2, -1, 3], [2, 4, 1, 9], [-1, -2, 4, 0]]. Verify the Rank-Nullity Theorem.', marks: '[15]' },
              ],
            },
            {
              heading: 'Section B — Orthogonality & Spectral Theory',
              questions: [
                { number: '3.', text: 'Apply the Gram-Schmidt process to orthogonalize the vectors v1 = (1, 1, 0), v2 = (1, 0, 1), and v3 = (0, 1, 1) in R^3 with the standard Euclidean inner product.', marks: '[15]' },
                { number: '4.', text: 'Compute all eigenvalues and corresponding eigenspaces of B = [[4, 1, 0], [0, 4, 0], [0, 0, 2]]. State whether B is diagonalizable over R and justify rigorously.', marks: '[20]' },
              ],
            },
          ],
        },
      },
      {
        id: 'doc-phys108-2024',
        categoryId: 'cat-phys',
        examType: 'Final',
        description: 'Final exam covering Maxwell equations, electrostatics, Gauss law, magnetic induction, and plane electromagnetic waves.',
        tags: ['electromagnetism', 'maxwell', 'optics', 'gauss-law'],
        spec: {
          institution: 'Academic Examination Archive',
          department: 'Department of Physics',
          examTitle: 'End-Semester Final Examination',
          courseCode: 'PHYS-108',
          subject: 'Electromagnetism and Wave Optics',
          year: 2024,
          semester: 'Spring',
          duration: '3 Hours',
          maxMarks: 80,
          instructions: [
            'Constants: epsilon_0 = 8.854 x 10^-12 F/m, mu_0 = 4 pi x 10^-7 H/m, c = 3.00 x 10^8 m/s.',
            'Include clean labeled vector diagrams for all field derivations.',
            'Scientific non-programmable calculators are permitted.',
          ],
          sections: [
            {
              heading: 'Part I — Electrostatics & Magnetostatics',
              questions: [
                { number: '1.', text: 'Using Gauss Law, derive the electric field magnitude E(r) both inside (r < R) and outside (r > R) a uniformly charged non-conducting solid sphere of total charge Q and radius R.', marks: '[15]' },
                { number: '2.', text: 'State the Biot-Savart Law and derive the magnetic field along the central axis of a circular current loop of radius a carrying steady current I at distance z from its center.', marks: '[15]' },
                { number: '3.', text: 'Calculate the energy stored per unit length inside a coaxial cable with inner radius a and outer radius b carrying steady current I in opposite directions.', marks: '[10]' },
              ],
            },
            {
              heading: 'Part II — Maxwell Equations & Interference',
              questions: [
                { number: '4.', text: 'Explain Maxwell displacement current term and derive the wave equation for the electric field E in free space, showing that phase velocity equals 1 / sqrt(mu_0 epsilon_0).', marks: '[20]' },
                { number: '5.', text: 'In a double-slit experiment with slit separation 0.25 mm and screen distance 1.40 m, coherent light of wavelength 560 nm produces interference fringes. Compute fringe spacing and explain the effect of placing a thin mica sheet over one slit.', marks: '[20]' },
              ],
            },
          ],
        },
      },
      {
        id: 'doc-cs412-2025',
        categoryId: 'cat-cs',
        examType: 'Midterm',
        description: 'Database internals midterm examining normalization (BCNF/3NF), SQL relational algebra, B+ tree indexing, and ACID concurrency.',
        tags: ['databases', 'sql', 'bcnf', 'transactions'],
        spec: {
          institution: 'Academic Examination Archive',
          department: 'Department of Computer Science',
          examTitle: 'Mid-Semester Examination',
          courseCode: 'CS-412',
          subject: 'Database Management Systems',
          year: 2025,
          semester: 'Autumn',
          duration: '2 Hours',
          maxMarks: 60,
          instructions: [
            'Write clean, standard ANSI SQL queries with no vendor-specific shortcuts.',
            'Clearly state assumptions if any schema constraints appear ambiguous.',
          ],
          sections: [
            {
              heading: 'Section A — Relational Algebra & SQL',
              questions: [
                { number: '1.', text: 'Given Student(sid, name, dept), Course(cid, title, credits), and Enroll(sid, cid, grade), write SQL queries to find students enrolled in every course offered by Computer Science.', marks: '[15]' },
                { number: '2.', text: 'Express a relational algebra query returning the names of instructors who have never taught a course with fewer than 20 students.', marks: '[10]' },
              ],
            },
            {
              heading: 'Section B — Normalization & Transactions',
              questions: [
                { number: '3.', text: 'Given relation R(A, B, C, D, E) and functional dependencies {A -> BC, CD -> E, B -> D, E -> A}, compute all candidate keys and decompose R into lossless BCNF where possible.', marks: '[15]' },
                { number: '4.', text: 'Construct a precedence graph for the schedule S: r1(X); r2(Z); r1(Z); r3(X); r3(Y); w1(X); w3(Y); r2(Y); w2(Z); w2(Y). Determine whether S is conflict-serializable and explain Strict 2PL prevention of cascading aborts.', marks: '[20]' },
              ],
            },
          ],
        },
      },
      {
        id: 'doc-ee205-2024',
        categoryId: 'cat-ee',
        examType: 'Final',
        description: 'Signals and systems paper covering Fourier series, Laplace transforms, LTI convolution, and Nyquist sampling theorem.',
        tags: ['signals', 'fourier', 'laplace', 'lti-systems'],
        spec: {
          institution: 'Academic Examination Archive',
          department: 'Department of Electrical Engineering',
          examTitle: 'End-Semester Final Examination',
          courseCode: 'EE-205',
          subject: 'Signals and Linear Systems',
          year: 2024,
          semester: 'Autumn',
          duration: '3 Hours',
          maxMarks: 100,
          instructions: [
            'Clearly identify Region of Convergence (ROC) for every Laplace and Z-transform.',
            'Attach labeled pole-zero plots for stability determinations.',
          ],
          sections: [
            {
              heading: 'Section A — Time & Frequency Analysis',
              questions: [
                { number: '1.', text: 'Compute the continuous-time convolution y(t) = x(t) * h(t) for x(t) = e^(-2t) u(t) and h(t) = u(t) - u(t - 3). Sketch the resulting waveform across all intervals.', marks: '[25]' },
                { number: '2.', text: 'State and prove the modulation property of the Continuous-Time Fourier Transform (CTFT). Explain how it underlies double-sideband AM radio transmission.', marks: '[25]' },
              ],
            },
            {
              heading: 'Section B — Transforms & Sampling',
              questions: [
                { number: '3.', text: 'Determine the bilateral Laplace transform and all possible Regions of Convergence for x(t) = e^(-3t)u(t) + e^(2t)u(-t). Which ROC corresponds to a BIBO stable system?', marks: '[25]' },
                { number: '4.', text: 'Explain the Nyquist-Shannon Sampling Theorem and demonstrate mathematically how aliasing occurs when a 9 kHz sinusoid is sampled at 12 kHz.', marks: '[25]' },
              ],
            },
          ],
        },
      },
      {
        id: 'doc-econ201-2023',
        categoryId: 'cat-econ',
        examType: 'Supplementary',
        description: 'Macroeconomics supplementary exam examining IS-LM equilibrium, Phillips curve expectations, and monetary policy transmission.',
        tags: ['macroeconomics', 'is-lm', 'monetary-policy', 'inflation'],
        spec: {
          institution: 'Academic Examination Archive',
          department: 'Department of Economics',
          examTitle: 'Supplementary Examination',
          courseCode: 'ECON-201',
          subject: 'Intermediate Macroeconomics',
          year: 2023,
          semester: 'Summer',
          duration: '2.5 Hours',
          maxMarks: 75,
          instructions: [
            'Support all equilibrium arguments with clearly labeled diagrams (IS-LM or AS-AD).',
            'Show algebraic derivations for all multiplier computations.',
          ],
          sections: [
            {
              heading: 'Section A — Short-Run Equilibrium',
              questions: [
                { number: '1.', text: 'Given C = 200 + 0.75(Y - T), I = 350 - 20r, G = 300, T = 200, and real money demand (M/P)^d = 0.5Y - 40r with M/P = 600, derive the IS and LM equations and solve for equilibrium Y and r.', marks: '[25]' },
                { number: '2.', text: 'Compare the magnitude of crowding out under a fixed exchange rate versus a floating exchange rate regime in the Mundell-Fleming model.', marks: '[25]' },
              ],
            },
            {
              heading: 'Section B — Inflation & Growth',
              questions: [
                { number: '3.', text: 'Derive the steady-state capital per worker in the Solow-Swan growth model with population growth n and depreciation delta. Discuss why an increase in savings raises growth only transiently.', marks: '[25]' },
              ],
            },
          ],
        },
      },
    ];

    const docs: DocumentRecord[] = [];
    for (const item of specs) {
      const pdfBuffer = generateQuestionPaperPdf(item.spec);
      const safeName = `${item.spec.courseCode.toLowerCase()}-${item.spec.semester.toLowerCase()}-${item.spec.year}-${item.examType.toLowerCase()}.pdf`;
      const storedFileName = `${item.id}.pdf`;
      const targetPath = resolveUploadPath(storedFileName);
      if (targetPath) {
        fs.writeFileSync(targetPath, pdfBuffer);
      }
      docs.push({
        id: item.id,
        title: `${item.spec.subject} — ${item.spec.examTitle}`,
        courseCode: item.spec.courseCode,
        subject: item.spec.subject,
        categoryId: item.categoryId,
        examType: item.examType,
        year: item.spec.year,
        semester: item.spec.semester,
        duration: item.spec.duration,
        maxMarks: item.spec.maxMarks,
        description: item.description,
        fileName: safeName,
        storedFileName,
        mimeType: 'application/pdf',
        fileSize: pdfBuffer.length,
        uploadedBy: 'system',
        uploadedByName: 'Archive Office',
        visibility: 'public',
        shareToken: crypto.randomBytes(12).toString('hex'),
        downloadCount: 0,
        viewCount: 0,
        tags: item.tags,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    this.documents = docs;
    this.activity = [
      {
        id: `act-${crypto.randomBytes(6).toString('hex')}`,
        timestamp: nowIso,
        userId: null,
        username: 'system',
        role: 'system',
        action: 'ARCHIVE_INITIALIZED',
        targetType: 'system',
        targetId: null,
        details: `Initialized local JSON storage with ${cats.length} categories and ${docs.length} public sample question papers.`,
        ipAddress: 'local',
      },
    ];

    if (writeJsonFiles) {
      fs.writeFileSync(FILES.categories, JSON.stringify(this.categories, null, 2), { mode: 0o600 });
      fs.writeFileSync(FILES.documents, JSON.stringify(this.documents, null, 2), { mode: 0o600 });
      fs.writeFileSync(FILES.activity, JSON.stringify(this.activity, null, 2), { mode: 0o600 });
    }
  }

  hasAnyAdmin(): boolean {
    return this.users.some((u) => u.role === 'admin' && u.status === 'active');
  }

  private async runLocked(key: string, fn: () => Promise<void>): Promise<void> {
    const prev = writeLocks.get(key) || Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    writeLocks.set(key, prev.then(() => next));
    await prev;
    try {
      await fn();
    } finally {
      release();
    }
  }

  async saveUsers(): Promise<void> {
    if (this.useMysql) {
      await this.runLocked('mysql:users', () => syncUsersToMysql(this.users));
      return;
    }
    await atomicWriteJson(FILES.users, this.users);
  }

  async saveDocuments(): Promise<void> {
    if (this.useMysql) {
      await this.runLocked('mysql:documents', () => syncDocumentsToMysql(this.documents));
      return;
    }
    await atomicWriteJson(FILES.documents, this.documents);
  }

  async saveCategories(): Promise<void> {
    if (this.useMysql) {
      await this.runLocked('mysql:categories', () => syncCategoriesToMysql(this.categories));
      return;
    }
    await atomicWriteJson(FILES.categories, this.categories);
  }

  async saveFolders(): Promise<void> {
    if (this.useMysql) {
      await this.runLocked('mysql:folders', () => syncFoldersToMysql(this.folders));
      return;
    }
    await atomicWriteJson(FILES.folders, this.folders);
  }

  async saveSettings(): Promise<void> {
    if (this.useMysql) {
      await this.runLocked('mysql:settings', () => saveSettingsToMysql(this.settings));
      return;
    }
    await atomicWriteJson(FILES.settings, this.settings);
  }

  async saveActivity(): Promise<void> {
    // Cap log file at most recent 1000 records to stay lightweight
    if (this.activity.length > 1000) {
      this.activity = this.activity.slice(0, 1000);
    }
    if (this.useMysql) {
      await this.runLocked('mysql:activity', () => syncActivityToMysql(this.activity));
      return;
    }
    await atomicWriteJson(FILES.activity, this.activity);
  }

  async saveSessions(): Promise<void> {
    const now = Date.now();
    this.sessions = this.sessions.filter((s) => new Date(s.expiresAt).getTime() > now);
    if (this.useMysql) {
      await this.runLocked('mysql:sessions', () => syncSessionsToMysql(this.sessions));
      return;
    }
    await atomicWriteJson(FILES.sessions, this.sessions);
  }

  async logActivity(entry: {
    userId: string | null;
    username: string;
    role: UserRole | 'guest' | 'system';
    action: string;
    targetType: ActivityLogRecord['targetType'];
    targetId?: string | null;
    details: string;
    ipAddress?: string;
  }): Promise<void> {
    this.activity.unshift({
      id: `act-${crypto.randomBytes(6).toString('hex')}`,
      timestamp: new Date().toISOString(),
      userId: entry.userId,
      username: entry.username,
      role: entry.role,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId ?? null,
      details: entry.details,
      ipAddress: entry.ipAddress || 'unknown',
    });
    await this.saveActivity();
  }

  private formatDeviceLabel(userAgent: string): string {
    const ua = userAgent || '';
    let os = 'Unknown OS';
    if (/iPhone/i.test(ua)) os = 'iPhone';
    else if (/iPad/i.test(ua)) os = 'iPad';
    else if (/Android/i.test(ua)) os = 'Android';
    else if (/Windows/i.test(ua)) os = 'Windows';
    else if (/Macintosh|Mac OS X/i.test(ua)) os = 'macOS';
    else if (/Linux/i.test(ua)) os = 'Linux';

    let browser = 'Browser';
    if (/Edg\//i.test(ua)) browser = 'Edge';
    else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
    else if (/Firefox\//i.test(ua)) browser = 'Firefox';
    else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
    else if (/curl/i.test(ua)) browser = 'CLI';

    return `${os} · ${browser}`;
  }

  async createSession(userId: string, userAgent: string): Promise<string> {
    const rawToken = generateToken(32);
    const tokenHash = hashSessionToken(rawToken);
    const now = Date.now();
    const expiresAt = new Date(now + 1000 * 60 * 60 * 24 * 7).toISOString(); // 7 days
    const safeUa = (userAgent || '').slice(0, 200);
    this.sessions.push({
      id: `ses-${crypto.randomBytes(8).toString('hex')}`,
      tokenHash,
      userId,
      createdAt: new Date(now).toISOString(),
      expiresAt,
      userAgent: safeUa,
      deviceLabel: this.formatDeviceLabel(safeUa),
    });
    await this.saveSessions();
    return rawToken;
  }

  listUserSessions(userId: string, currentRawToken?: string): Array<{ id: string; deviceLabel: string; createdAt: string; expiresAt: string; isCurrent: boolean }> {
    const currentHash = currentRawToken ? hashSessionToken(currentRawToken) : null;
    const now = Date.now();
    let changed = false;
    const items = this.sessions
      .filter((s) => s.userId === userId && new Date(s.expiresAt).getTime() > now)
      .map((s) => {
        if (!s.id) {
          s.id = `ses-${crypto.randomBytes(8).toString('hex')}`;
          changed = true;
        }
        return {
          id: s.id,
          deviceLabel: s.deviceLabel || this.formatDeviceLabel(s.userAgent),
          createdAt: s.createdAt,
          expiresAt: s.expiresAt,
          isCurrent: Boolean(currentHash && s.tokenHash === currentHash),
        };
      })
      .sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    if (changed) void this.saveSessions();
    return items;
  }

  async destroySessionById(userId: string, sessionId: string): Promise<boolean> {
    const before = this.sessions.length;
    this.sessions = this.sessions.filter((s) => !(s.userId === userId && s.id === sessionId));
    if (this.sessions.length === before) return false;
    await this.saveSessions();
    return true;
  }

  async destroyOtherSessions(userId: string, currentRawToken: string): Promise<number> {
    const currentHash = hashSessionToken(currentRawToken);
    const before = this.sessions.length;
    this.sessions = this.sessions.filter((s) => s.userId !== userId || s.tokenHash === currentHash);
    const removed = before - this.sessions.length;
    if (removed > 0) await this.saveSessions();
    return removed;
  }

  async destroySession(rawToken: string): Promise<void> {
    const tokenHash = hashSessionToken(rawToken);
    this.sessions = this.sessions.filter((s) => s.tokenHash !== tokenHash);
    await this.saveSessions();
  }

  async destroyUserSessions(userId: string): Promise<void> {
    this.sessions = this.sessions.filter((s) => s.userId !== userId);
    await this.saveSessions();
  }

  getUserFromToken(rawToken: string | null): UserRecord | null {
    if (!rawToken) return null;
    const tokenHash = hashSessionToken(rawToken);
    const session = this.sessions.find((s) => s.tokenHash === tokenHash);
    if (!session) return null;
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      this.sessions = this.sessions.filter((s) => s.tokenHash !== tokenHash);
      void this.saveSessions();
      return null;
    }
    const user = this.users.find((u) => u.id === session.userId);
    if (!user || user.status !== 'active') return null;
    return user;
  }

  getStorageStats(): { totalUploadBytes: number; totalJsonBytes: number; fileCount: number; jsonFiles: Array<{ name: string; bytes: number }> } {
    let totalUploadBytes = 0;
    let fileCount = 0;
    if (fs.existsSync(UPLOADS_DIR)) {
      for (const f of fs.readdirSync(UPLOADS_DIR)) {
        const full = resolveUploadPath(f);
        if (full && fs.existsSync(full)) {
          const stat = fs.statSync(full);
          if (stat.isFile()) {
            totalUploadBytes += stat.size;
            fileCount += 1;
          }
        }
      }
    }
    const jsonFiles: Array<{ name: string; bytes: number }> = [];
    let totalJsonBytes = 0;
    for (const [name, p] of Object.entries(FILES)) {
      const bytes = fs.existsSync(p) ? fs.statSync(p).size : 0;
      totalJsonBytes += bytes;
      jsonFiles.push({ name: `${name}.json`, bytes });
    }
    return { totalUploadBytes, totalJsonBytes, fileCount, jsonFiles };
  }
}

export const store = new LocalJsonStore();
