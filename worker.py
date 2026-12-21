import json,sys
from contextlib import ExitStack
from pathlib import Path
import numpy as np,soundfile as sf,torch
from demucs.apply import apply_model
from demucs.pretrained import get_model
RATE=44100
MODELS={'2':'htdemucs','hifi':'htdemucs_ft','4':'htdemucs','6':'htdemucs_6s','auto':'htdemucs_6s'}
def send(message,percent):print(json.dumps({'message':message,'percent':percent}),flush=True)
def separate(folder,mode,choice):
 device='cuda' if choice=='auto' and torch.cuda.is_available() else 'cpu';torch.set_num_threads(min(8,torch.get_num_threads()));send('Loading or downloading '+MODELS[mode],8);model=get_model(MODELS[mode]).eval();names=model.sources if mode in ('4','6','auto') else ['vocals','instrumental']
 with ExitStack() as stack:
  song=stack.enter_context(sf.SoundFile(folder/'mix.wav'));outputs=[stack.enter_context(sf.SoundFile(folder/(name.lower()+'.raw'),'w',RATE,2,format='RAW',subtype='FLOAT')) for name in names];step=RATE*24;tail=None
  for start in range(0,len(song),step):
   send('Separating on '+device.upper(),12+int(73*start/len(song)));song.seek(start);samples=song.read(step+RATE,dtype='float32');wave=torch.from_numpy(samples.T.copy());ref=wave.mean(0);scale=ref.std(unbiased=False).clamp_min(1e-6);normalized=(wave-ref.mean())/scale
   try:stems=apply_model(model,normalized[None],device=device,shifts=2 if mode=="hifi" else 1)[0]
   except RuntimeError:
    if device!='cuda':raise
    device='cpu';send('GPU memory low 璺?retrying on CPU',15);model.cpu();torch.cuda.empty_cache();stems=apply_model(model,normalized[None],device=device,shifts=2 if mode=="hifi" else 1)[0]
   stems=stems*scale+ref.mean()
   if len(names)==2:
    vocals=stems[model.sources.index('vocals')];stems=torch.stack([vocals,stems.sum(0)-vocals])
   if not torch.isfinite(stems).all():raise ValueError('Invalid model output. Retry with CPU processing.')
   if tail is not None:
    n=tail.shape[-1];fade=torch.linspace(0,1,n);stems[:,:,:n]=tail*(1-fade)+stems[:,:,:n]*fade
   if len(samples)==step+RATE:tail=stems[:,:,step:].clone()
   else:tail=None
   end=step if len(samples)>step else len(samples)
   for out,audio in zip(outputs,stems):out.write(np.ascontiguousarray(audio[:,:end].T.numpy()))
 if len(names)==2:
  vocal_path=folder/'vocals.raw';music_path=folder/'instrumental.raw'
  vocal=np.memmap(vocal_path,dtype='<f4',mode='r+',shape=(len(song),2))
  music=np.memmap(music_path,dtype='<f4',mode='r+',shape=(len(song),2))
  with sf.SoundFile(folder/'mix.wav') as source:
   for start in range(0,len(source),step):
    source.seek(start);count=min(step,len(source)-start);original=source.read(count,dtype='float32')
    music[start:start+count]=original-vocal[start:start+count]
  music.flush();del vocal,music
 send('Preparing waveforms and exports',86)
if __name__=='__main__':
 with torch.inference_mode():separate(Path(sys.argv[1]),sys.argv[2],sys.argv[3])
