import type { StorageAdapter } from "./types";

export class OPFSAdapter implements StorageAdapter<File> {
	private directoryName: string;

	constructor(directoryName = "media") {
		this.directoryName = directoryName;
	}

	private async getDirectory(): Promise<FileSystemDirectoryHandle> {
		if (!OPFSAdapter.isSupported()) {
			throw new Error("OPFS is not supported in this browser");
		}
		const opfsRoot = await navigator.storage.getDirectory();
		return await opfsRoot.getDirectoryHandle(this.directoryName, {
			create: true,
		});
	}

	async get(key: string): Promise<File | null> {
		try {
			const directory = await this.getDirectory();
			const fileHandle = await directory.getFileHandle(key);
			return await fileHandle.getFile();
		} catch (error) {
			if ((error as Error).name === "NotFoundError") {
				return null;
			}
			if ((error as Error).message?.includes("OPFS is not supported")) {
				return null;
			}
			throw error;
		}
	}

	async set(key: string, file: File): Promise<void> {
		if (!OPFSAdapter.isSupported()) {
			console.warn("OPFS not supported, using in-memory fallback");
			return;
		}
		const directory = await this.getDirectory();
		const fileHandle = await directory.getFileHandle(key, { create: true });
		const writable = await fileHandle.createWritable();

		await writable.write(file);
		await writable.close();
	}

	async remove(key: string): Promise<void> {
		try {
			const directory = await this.getDirectory();
			await directory.removeEntry(key);
		} catch (error) {
			if ((error as Error).message?.includes("OPFS is not supported")) {
				return;
			}
			if ((error as Error).name !== "NotFoundError") {
				throw error;
			}
		}
	}

	async list(): Promise<string[]> {
		if (!OPFSAdapter.isSupported()) {
			return [];
		}
		const directory = await this.getDirectory();
		const keys: string[] = [];

		for await (const name of directory.keys()) {
			keys.push(name);
		}

		return keys;
	}

	async clear(): Promise<void> {
		if (!OPFSAdapter.isSupported()) {
			return;
		}
		const directory = await this.getDirectory();

		for await (const name of directory.keys()) {
			await directory.removeEntry(name);
		}
	}

	// Helper method to check OPFS support
	static isSupported(): boolean {
		return (
			typeof navigator !== "undefined" &&
			"storage" in navigator &&
			"getDirectory" in navigator.storage
		);
	}
}
