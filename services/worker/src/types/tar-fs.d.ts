// tar-fs ships no types and we only use pack(). Declared here so we do not need
// an extra @types package. (tar-fs is already installed as a dockerode dependency.)
declare module 'tar-fs' {
    import { Readable } from 'stream'

    interface PackOptions {
        ignore?: (name: string) => boolean
        entries?: string[]
    }

    export function pack(cwd: string, opts?: PackOptions): Readable
}
