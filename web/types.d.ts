declare module 'signalsmith-stretch' {
  export default function stretch(context: AudioContext, options?: AudioWorkletNodeOptions): Promise<AudioWorkletNode & {
    inputTime: number;
    addBuffers(channels: Float32Array[]): Promise<number>;
    schedule(change: {active:boolean;input:number;rate:number;semitones:number;loopStart?:number;loopEnd?:number}):Promise<void>;
    setUpdateInterval(seconds:number,callback:(time:number)=>void):Promise<void>;
  }>;
}
