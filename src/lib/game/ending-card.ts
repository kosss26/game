const covers:Record<string,string>={forest:"tihiy-chas",winter:"beliy-shum",aurora:"severnoe-siyanie",perseids:"petlya",radio:"ne-spitsya",pryanik:"otlozhennye"};
export async function makeEndingCard(title:string,coverStyle:string|null,opened:number,total:number):Promise<File>{
  const canvas=document.createElement("canvas");canvas.width=1080;canvas.height=1350;
  const c=canvas.getContext("2d");if(!c)throw new Error("Canvas unavailable");
  c.fillStyle="#090a0f";c.fillRect(0,0,1080,1350);
  const cover=covers[coverStyle||"forest"];
  if(cover){const image=new Image();image.src=`/story-covers/${cover}-1200.webp`;await image.decode().catch(()=>undefined);if(image.naturalWidth){const scale=Math.max(1080/image.width,850/image.height);c.drawImage(image,(1080-image.width*scale)/2,0,image.width*scale,image.height*scale);}}
  const shade=c.createLinearGradient(0,130,0,1050);shade.addColorStop(0,"#090a0f33");shade.addColorStop(.7,"#090a0fee");shade.addColorStop(1,"#090a0f");c.fillStyle=shade;c.fillRect(0,0,1080,1350);
  c.textAlign="center";c.fillStyle="#d3bcff";c.font="600 42px sans-serif";c.fillText("☾  ПОЛНОЧЬ",540,130);
  c.font="600 34px sans-serif";c.fillText("ИСТОРИЯ ЗАВЕРШЕНА",540,740);
  c.fillStyle="#fff";c.font="700 60px Georgia, serif";
  const words=title.split(" ");let line="",y=830;for(const word of words){const test=line?line+" "+word:word;if(c.measureText(test).width>900&&line){c.fillText(line,540,y);y+=70;line=word}else line=test}c.fillText(line,540,y);
  c.font="38px sans-serif";c.fillStyle="#c7b1ea";c.fillText(`Открыто концовок: ${opened} из ${total}`,540,1040);
  c.fillStyle="#f2eafa";c.font="38px sans-serif";c.fillText("А какую концовку получишь ты?",540,1148);
  c.strokeStyle="#7861a5";c.lineWidth=3;c.strokeRect(54,54,972,1242);
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));if(!blob)throw new Error("Card unavailable");
  return new File([blob],"polnoch-finale.png",{type:"image/png"});
}
