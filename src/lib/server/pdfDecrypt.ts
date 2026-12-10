import createQpdf from '@neslinesli93/qpdf-wasm';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

interface QpdfRuntime {
	callMain: (args: string[]) => number;
	FS: {
		writeFile: (path: string, data: Uint8Array) => void;
		readFile: (path: string) => Uint8Array;
		unlink: (path: string) => void;
	};
}

let qpdfPromise: Promise<QpdfRuntime> | null = null;
let qpdfQueue: Promise<void> = Promise.resolve();
let tempSeq = 0;

function resolveQpdfWasmPath(): string {
	// Fallback lets esbuild CJS test bundles resolve without import.meta.url.
	const baseUrl = import.meta.url || pathToFileURL(`${process.cwd()}/package.json`).href;
	return createRequire(baseUrl).resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');
}

function getQpdf(): Promise<QpdfRuntime> {
	if (!qpdfPromise) {
		const wasmPath = resolveQpdfWasmPath();
		qpdfPromise = createQpdf({ locateFile: () => wasmPath }) as unknown as Promise<QpdfRuntime>;
	}
	return qpdfPromise;
}

function withQpdf<T>(fn: (qpdf: QpdfRuntime) => T | Promise<T>): Promise<T> {
	const run = qpdfQueue.then(async () => fn(await getQpdf()));
	qpdfQueue = run.then(
		() => undefined,
		() => undefined
	);
	return run;
}

function safeUnlink(fs: QpdfRuntime['FS'], path: string): void {
	try {
		fs.unlink(path);
	} catch {
		// Ignore missing temp files on failed attempts.
	}
}

function hasEncryptMarker(pdfBytes: Uint8Array): boolean {
	return Buffer.from(pdfBytes).includes('/Encrypt');
}

/**
 * Strips PDF encryption using qpdf-wasm so stored PDFs open without a password.
 * Returns original bytes untouched if unencrypted or if none of the passwords match.
 */
export async function decryptPdfBytes(
	pdfBytes: Uint8Array,
	passwordOrCandidates: string | string[]
): Promise<{ bytes: Uint8Array; decrypted: boolean }> {
	if (!hasEncryptMarker(pdfBytes)) {
		return { bytes: pdfBytes, decrypted: false };
	}

	const attempts =
		typeof passwordOrCandidates === 'string'
			? [passwordOrCandidates]
			: [...new Set(['', ...passwordOrCandidates])];

	return withQpdf((qpdf) => {
		const id = ++tempSeq;
		const inPath = `/in_${id}.pdf`;
		const outPath = `/out_${id}.pdf`;
		qpdf.FS.writeFile(inPath, pdfBytes);

		try {
			for (const password of attempts) {
				safeUnlink(qpdf.FS, outPath);
				const exitCode = qpdf.callMain([`--password=${password}`, '--decrypt', inPath, outPath]);
				// qpdf exits 0 on clean success and 3 when output succeeded with non-fatal warnings.
				if (exitCode === 0 || exitCode === 3) {
					const outBytes = qpdf.FS.readFile(outPath);
					if (outBytes.byteLength > 0) {
						return { bytes: outBytes.slice(), decrypted: true };
					}
				}
			}

			console.warn('Could not decrypt PDF before storage; storing original bytes.');
			return { bytes: pdfBytes, decrypted: false };
		} finally {
			safeUnlink(qpdf.FS, inPath);
			safeUnlink(qpdf.FS, outPath);
		}
	});
}
