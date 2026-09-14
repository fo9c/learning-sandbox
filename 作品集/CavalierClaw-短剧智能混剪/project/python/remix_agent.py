#!/usr/bin/env python3
"""Deterministic FFmpeg auto-remix engine with highlight selection and material ledger."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
import re
import shutil
import sqlite3
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

VIDEO_EXT={".mp4",".mov",".mkv",".avi",".webm",".m4v"}
IMAGE_EXT={".png",".jpg",".jpeg",".webp",".gif"}
AUDIO_EXT={".mp3",".wav",".m4a",".aac",".flac",".ogg"}

def emit(kind: str, **payload: Any) -> None:
    print(json.dumps({"type":kind,**payload},ensure_ascii=False),flush=True)

def tool(name: str) -> str:
    configured=os.environ.get("CAVALIER_"+name.upper(),"")
    if configured and Path(configured).is_file(): return configured
    found=shutil.which(name)
    if found:return found
    raise RuntimeError(f"未找到 {name}。请安装或放入 runtime/media 对应平台目录。")

def execute(args:list[str],check:bool=True)->subprocess.CompletedProcess[str]:
    proc=subprocess.run(args,text=True,encoding="utf-8",errors="replace",stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    if check and proc.returncode:
        raise RuntimeError(f"命令失败 ({proc.returncode}): {Path(args[0]).name}\n{proc.stderr[-5000:]}")
    return proc

def sha_file(path:Path)->str:
    h=hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda:stream.read(1024*1024),b""):h.update(chunk)
    return h.hexdigest()

def probe(path:Path)->dict[str,Any]:
    raw=execute([tool("ffprobe"),"-v","error","-show_streams","-show_format","-of","json",str(path)]).stdout
    data=json.loads(raw);video=next((x for x in data.get("streams",[]) if x.get("codec_type")=="video"),{});audio=next((x for x in data.get("streams",[]) if x.get("codec_type")=="audio"),None)
    duration=float(data.get("format",{}).get("duration") or video.get("duration") or 0)
    return{"duration":duration,"width":int(video.get("width") or 0),"height":int(video.get("height") or 0),"has_audio":bool(audio),"video_codec":video.get("codec_name"),"audio_codec":audio.get("codec_name") if audio else None}

def media_files(folder:str,extensions:set[str])->list[Path]:
    if not folder:return[]
    root=Path(folder);return sorted([p.resolve() for p in root.rglob("*") if p.is_file() and p.suffix.lower() in extensions])

def scene_times(source:Path,duration:float)->list[float]:
    proc=execute([tool("ffmpeg"),"-hide_banner","-i",str(source),"-filter:v","select=gt(scene\\,0.28),showinfo","-an","-f","null","-"],False)
    times=[]
    for value in re.findall(r"pts_time:([0-9.]+)",proc.stderr):
        point=float(value)
        if 0.25<point<duration-0.25:times.append(point)
    return sorted(set(round(x,3) for x in times))

def choose_segments(duration:float,target:float,scenes:list[float])->list[dict[str,float]]:
    target=min(target,duration)
    if duration<=target+0.25:return[{"start":0.0,"end":round(duration,3),"score":1.0}]
    pieces=max(2,min(6,round(target/6)));piece=target/pieces
    candidates=[]
    anchors=scenes or [duration*(i+1)/(pieces+1) for i in range(pieces)]
    for anchor in anchors:
        start=max(0,min(duration-piece,anchor-piece*0.32));end=start+piece
        density=sum(1 for x in scenes if start<=x<=end);central=1-abs((start+end)/2-duration/2)/max(duration/2,1)
        candidates.append((density*2+central,start,end))
    selected=[]
    for score,start,end in sorted(candidates,reverse=True):
        if all(end<=s-0.15 or start>=e+0.15 for _,s,e in selected):selected.append((score,start,end))
        if len(selected)>=pieces:break
    while len(selected)<pieces:
        start=(duration-piece)*len(selected)/max(pieces-1,1);end=start+piece
        if all(end<=s-0.05 or start>=e+0.05 for _,s,e in selected):selected.append((0.1,start,end))
        else:
            gap_start=max([e for _,s,e in selected if e<duration-piece]+[0]);selected.append((0.05,min(gap_start,duration-piece),min(gap_start+piece,duration)))
    selected=sorted(selected[:pieces],key=lambda x:x[1])
    return[{"start":round(s,3),"end":round(e,3),"score":round(score,3)} for score,s,e in selected]

def choose_contiguous_segment(duration:float,target:float,scenes:list[float])->list[dict[str,float]]:
    target=min(target,duration)
    if duration<=target+0.25:return[{"start":0.0,"end":round(duration,3),"score":1.0}]
    starts={0.0,max(0.0,duration-target)}
    for point in scenes:starts.add(max(0.0,min(duration-target,point-target*.45)))
    candidates=[]
    for start in starts:
        end=start+target;density=sum(1 for point in scenes if start<=point<=end);central=1-abs((start+end)/2-duration/2)/max(duration/2,1);candidates.append((density*2+central,start,end))
    score,start,end=max(candidates,key=lambda item:(item[0],-item[1]))
    return[{"start":round(start,3),"end":round(end,3),"score":round(score,3)}]

def render_highlights(source:Path,out:Path,segments:list[dict[str,float]],info:dict[str,Any],encoding:dict[str,Any])->None:
    filters=[];joins=[]
    for index,seg in enumerate(segments):
        filters.append(f"[0:v]trim=start={seg['start']}:end={seg['end']},setpts=PTS-STARTPTS[v{index}]");joins.append(f"[v{index}]")
        if info["has_audio"]:filters.append(f"[0:a]atrim=start={seg['start']}:end={seg['end']},asetpts=PTS-STARTPTS[a{index}]");joins.append(f"[a{index}]")
    if info["has_audio"]:filters.append("".join(joins)+f"concat=n={len(segments)}:v=1:a=1[vout][aout]")
    else:filters.append("".join(joins)+f"concat=n={len(segments)}:v=1:a=0[vout]")
    args=[tool("ffmpeg"),"-y","-hide_banner","-i",str(source),"-filter_complex",";".join(filters),"-map","[vout]"]
    if info["has_audio"]:args += ["-map","[aout]"]
    args += ["-c:v",encoding.get("codec","libx264"),"-preset","veryfast","-crf",str(encoding.get("crf",22))]
    if info["has_audio"]:args += ["-c:a",encoding.get("audioCodec","aac"),"-b:a",encoding.get("audioBitrate","192k")]
    args += ["-movflags","+faststart",str(out)];execute(args)

def ensure_ledger(db:sqlite3.Connection)->None:
    db.executescript("""
    CREATE TABLE IF NOT EXISTS material_assets(id TEXT PRIMARY KEY,kind TEXT NOT NULL,path TEXT NOT NULL UNIQUE,sha256 TEXT NOT NULL,duration REAL,width INTEGER,height INTEGER,last_used_at INTEGER,use_count INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS material_usage(job_id TEXT NOT NULL,asset_id TEXT NOT NULL,role TEXT NOT NULL,variant_index INTEGER NOT NULL,used_at INTEGER NOT NULL,PRIMARY KEY(job_id,asset_id,role,variant_index));
    """)

def register_asset(db:sqlite3.Connection,path:Path,kind:str)->dict[str,Any]:
    digest=sha_file(path);asset_id="asset_"+digest[:24];details={"duration":None,"width":None,"height":None}
    if path.suffix.lower() in VIDEO_EXT:
        try:details.update(probe(path))
        except Exception:pass
    stamp=int(time.time()*1000)
    db.execute("INSERT INTO material_assets(id,kind,path,sha256,duration,width,height,created_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(path) DO UPDATE SET sha256=excluded.sha256,kind=excluded.kind",(asset_id,kind,str(path),digest,details.get("duration"),details.get("width"),details.get("height"),stamp));db.commit()
    row=db.execute("SELECT id,path,sha256,last_used_at,use_count FROM material_assets WHERE path=?",(str(path),)).fetchone()
    return{"id":row[0],"path":Path(row[1]),"sha256":row[2],"last_used_at":row[3],"use_count":row[4]}

def select_assets(db:sqlite3.Connection,files:list[Path],kind:str,count:int,cooldown_days:float,strict:bool,rng:random.Random)->list[dict[str,Any]|None]:
    if not files:return[None]*count
    assets=[register_asset(db,p,kind) for p in files];cutoff=int((time.time()-cooldown_days*86400)*1000)
    eligible=[a for a in assets if not a["last_used_at"] or a["last_used_at"]<cutoff]
    if len(eligible)<count and strict:raise RuntimeError(f"{kind} 素材不足：需要 {count} 个冷却期外的不重复素材，当前只有 {len(eligible)} 个。请补充素材或关闭严格不重复。")
    pool=eligible if len(eligible)>=count else sorted(assets,key=lambda a:(a["last_used_at"] or 0,a["use_count"]))
    rng.shuffle(pool)
    if len(pool)>=count:return pool[:count]
    return[pool[index%len(pool)] for index in range(count)]

def escape_color(value:str)->str:return value.replace("#","0x")

def title_color(value:str,default:tuple[int,int,int,int])->tuple[int,int,int,int]:
    """Convert the UI's #RRGGBB color to a Pillow RGBA tuple."""
    raw=str(value or "").strip().lstrip("#")
    if len(raw)==3:raw="".join(char*2 for char in raw)
    if len(raw)!=6 or any(char not in "0123456789abcdefABCDEF" for char in raw):return default
    return tuple(int(raw[index:index+2],16) for index in (0,2,4))+(default[3],)

def create_title_card(text:str,out:Path,width:int,config:dict[str,Any])->Path|None:
    if not text.strip():return None
    height=max(32,int(config.get("height",128)));font_size=max(16,int(config.get("fontSize",64)));stroke=max(0,min(18,int(config.get("strokeWidth",4))));font_candidates=[]
    if os.name=="nt":font_candidates += [Path(os.environ.get("WINDIR","C:/Windows"))/"Fonts"/"msyhbd.ttc",Path(os.environ.get("WINDIR","C:/Windows"))/"Fonts"/"simhei.ttf",Path(os.environ.get("WINDIR","C:/Windows"))/"Fonts"/"arialbd.ttf"]
    else:font_candidates += [Path("/System/Library/Fonts/PingFang.ttc"),Path("/System/Library/Fonts/Hiragino Sans GB.ttc"),Path("/System/Library/Fonts/STHeiti Medium.ttc"),Path("/System/Library/Fonts/Supplemental/Arial Unicode.ttf"),Path("/System/Library/Fonts/Supplemental/Arial Bold.ttf")]
    font=next((path for path in font_candidates if path.is_file()),None)
    color=title_color(config.get("color"), (255,255,255,255));stroke_color=title_color(config.get("strokeColor"),(17,24,27,255));shadow_base=title_color(config.get("shadowColor"),(0,0,0,255));shadow=shadow_base[:3]+(max(0,min(255,round(float(config.get("shadowOpacity",.72))*255))),);background_base=title_color(config.get("backgroundColor"),(0,0,0,255));background=background_base[:3]+(max(0,min(255,round(float(config.get("backgroundOpacity",.55))*255))),)
    try:
        from PIL import Image,ImageDraw,ImageFont,ImageFilter
        image=Image.new("RGBA",(width,height),(0,0,0,0));draw=ImageDraw.Draw(image);chosen=ImageFont.truetype(str(font),font_size) if font else ImageFont.load_default();spacing=max(2,round(font_size*.12))
        def bounds(current_font):return draw.multiline_textbbox((0,0),text,font=current_font,stroke_width=stroke,spacing=spacing,align="center")
        bbox=bounds(chosen)
        while font_size>16 and bbox[2]-bbox[0]>width-24:
            font_size-=2;chosen=ImageFont.truetype(str(font),font_size) if font else chosen;spacing=max(2,round(font_size*.12));bbox=bounds(chosen)
        text_width,text_height=bbox[2]-bbox[0],bbox[3]-bbox[1];x=(width-text_width)/2-bbox[0];y=(height-text_height)/2-bbox[1]
        pad_x=max(0,min(80,int(config.get("paddingX",14))));pad_y=max(0,min(48,int(config.get("paddingY",7))));radius=max(0,min(48,int(config.get("backgroundRadius",10))));bg_box=(x-pad_x,y-pad_y,x+text_width+pad_x,y+text_height+pad_y)
        shadow_enabled=bool(config.get("shadowEnabled",True));offset_x=int(config.get("shadowOffsetX",0));offset_y=int(config.get("shadowOffsetY",3));blur=max(0,min(30,int(config.get("shadowBlur",6))))
        if shadow_enabled and shadow[3]>0:
            shadow_layer=Image.new("RGBA",(width,height),(0,0,0,0));shadow_draw=ImageDraw.Draw(shadow_layer);shadow_draw.multiline_text((x+offset_x,y+offset_y),text,font=chosen,fill=shadow,stroke_width=stroke,stroke_fill=shadow,spacing=spacing,align="center")
            if blur:shadow_layer=shadow_layer.filter(ImageFilter.GaussianBlur(blur))
            image=Image.alpha_composite(image,shadow_layer);draw=ImageDraw.Draw(image)
        if bool(config.get("backgroundEnabled",False)) and background[3]>0:draw.rounded_rectangle(bg_box,radius=radius,fill=background)
        draw.multiline_text((x,y),text,font=chosen,fill=color,stroke_width=stroke,stroke_fill=stroke_color,spacing=spacing,align="center")
        image.save(out);return out
    except ImportError:
        magick=shutil.which("magick") or shutil.which("convert")
        if not magick:raise RuntimeError("标题渲染需要 Pillow 或 ImageMagick")
        # Render a tight text layer first, then compose it onto the configured
        # title canvas. This keeps transparent margins and makes shadow/plate
        # effects work on macOS where Pillow may not be bundled.
        base=out.with_name(f".{out.stem}-text{out.suffix}");fill_layer=out.with_name(f".{out.stem}-fill{out.suffix}");styled=out.with_name(f".{out.stem}-styled{out.suffix}");mask=out.with_name(f".{out.stem}-mask{out.suffix}")
        try:
            operator="caption" if "\n" in text else "label";render_text=text if operator=="caption" else text.replace("\n"," ")
            # ImageMagick can paint a dense CJK glyph entirely with a wide
            # stroke. Render the outline and fill as separate layers so the
            # configured text color always remains visible.
            args=[magick,"-background","none","-fill",config.get("strokeColor","#11181b") if stroke else config.get("color","#ffffff"),"-stroke",config.get("strokeColor","#11181b") if stroke else "none","-strokewidth",str(stroke),"-pointsize",str(font_size)]
            if font:args += ["-font",str(font)]
            args += [f"{operator}:{render_text}","-trim","+repage","-alpha","on","-colorspace","sRGB","-type","TrueColorAlpha",str(base)];execute(args)
            if stroke:
                fill_args=[magick,"-background","none","-fill",config.get("color","#ffffff"),"-stroke","none","-pointsize",str(font_size)]
                if font:fill_args += ["-font",str(font)]
                fill_args += [f"{operator}:{render_text}","-trim","+repage","-alpha","on","-colorspace","sRGB","-type","TrueColorAlpha",str(fill_layer)];execute(fill_args);execute([magick,str(base),str(fill_layer),"-gravity","center","-composite","-alpha","on","-colorspace","sRGB","-type","TrueColorAlpha",str(base)])
            if bool(config.get("backgroundEnabled",False)):
                br,bg,bb,_=title_color(config.get("backgroundColor"),(0,0,0,255));background_opacity=max(0,min(1,float(config.get("backgroundOpacity",.55))));background_rgba=f"rgba({br},{bg},{bb},{background_opacity:.3f})";pad_x=max(0,min(80,int(config.get("paddingX",14))));pad_y=max(0,min(48,int(config.get("paddingY",7))));execute([magick,str(base),"-background",background_rgba,"-bordercolor",background_rgba,"-border",f"{pad_x}x{pad_y}","-alpha","set",str(styled)])
                radius=max(0,min(48,int(config.get("backgroundRadius",10))));dimensions=execute([magick,"identify","-format","%w %h",str(styled)]).stdout.strip().split();styled_width,styled_height=(int(dimensions[0]),int(dimensions[1]));radius=min(radius,styled_width//2,styled_height//2);execute([magick,"-size",f"{styled_width}x{styled_height}","xc:none","-fill","white","-draw",f"roundrectangle 0,0,{styled_width-1},{styled_height-1} {radius},{radius}",str(mask)]);execute([magick,str(styled),str(mask),"-compose","DstIn","-composite",str(styled)])
            else:execute([magick,str(base),str(styled)])
            if bool(config.get("shadowEnabled",True)):
                sr,sg,sb,_=title_color(config.get("shadowColor"),(0,0,0,255));shadow_opacity=max(0,min(100,int(float(config.get("shadowOpacity",.72))*100)));shadow_rgba=f"rgba({sr},{sg},{sb},{shadow_opacity/100:.3f})";shadow_blur=max(0,min(30,int(config.get("shadowBlur",6))));offset_x=int(config.get("shadowOffsetX",0));offset_y=int(config.get("shadowOffsetY",3));compose=[magick,str(styled),"(","+clone","-background",shadow_rgba,"-shadow",f"{shadow_opacity}x{shadow_blur}+{offset_x}+{offset_y}",")","+swap","-layers","merge","-gravity","center","-extent",f"{width}x{height}","-alpha","on","-colorspace","sRGB","-type","TrueColorAlpha",str(out)]
            else:compose=[magick,"-size",f"{width}x{height}","xc:none",str(styled),"-gravity","center","-composite","-alpha","on","-colorspace","sRGB","-type","TrueColorAlpha",str(out)]
            execute(compose);return out
        finally:
            for temporary in (base,fill_layer,styled,mask):
                try:temporary.unlink()
                except FileNotFoundError:pass

def render_variant(main:Path,out:Path,background:Path|None,overlays:list[Path],music:Path|None,title_card:Path|None,template:dict[str,Any],duration:float)->None:
    canvas=template["canvas"];main_cfg=template["main"];bg_cfg=template["background"];effect=template["topEffect"];audio=template["audio"];enc=template["encoding"]
    width,height,fps=int(canvas["width"]),int(canvas["height"]),int(canvas.get("fps",30));main_w,main_h=int(main_cfg["width"]),int(main_cfg["height"]);x=int(main_cfg.get("x",(width-main_w)//2));y=int(main_cfg["y"])
    args=[tool("ffmpeg"),"-y","-hide_banner","-i",str(main)];index=1;bg_index=music_index=title_index=None;overlay_indices=[]
    if background:args += ["-stream_loop","-1","-i",str(background)];bg_index=index;index+=1
    for overlay in overlays:
        if overlay.suffix.lower() in {".png",".jpg",".jpeg",".webp"}:args += ["-loop","1","-i",str(overlay)]
        else:args += ["-stream_loop","-1","-i",str(overlay)]
        overlay_indices.append(index);index+=1
    if title_card:args += ["-loop","1","-i",str(title_card)];title_index=index;index+=1
    if music:args += ["-stream_loop","-1","-i",str(music)];music_index=index
    filters=[]
    if bg_index is not None:
        filters.append(f"[{bg_index}:v]scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},eq=brightness={bg_cfg.get('brightness',-0.18)},boxblur={bg_cfg.get('blur',18)}:2[bg]")
        filters.append(f"[0:v]scale={main_w}:{main_h}:force_original_aspect_ratio=decrease[main]")
    else:
        filters.append("[0:v]split=2[main_src][bg_src]")
        filters.append(f"[bg_src]scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},eq=brightness={bg_cfg.get('brightness',-0.18)},boxblur={bg_cfg.get('blur',18)}:2[bg]")
        filters.append(f"[main_src]scale={main_w}:{main_h}:force_original_aspect_ratio=decrease[main]")
    main_x=f"{x}+({main_w}-overlay_w)/2";main_y=f"{y}+({main_h}-overlay_h)/2";border=int(main_cfg.get('borderWidth',0));filters.append(f"[bg][main]overlay=x={main_x}:y={main_y}:shortest=1[layer0]");last="layer0"
    if border>0:filters.append(f"[{last}]drawbox=x={x}:y={y}:w={main_w}:h={main_h}:color={escape_color(main_cfg.get('borderColor','#ffffff'))}:t={border}[framed]");last="framed"
    overlay_cfg=template.get("overlay",{});mode=overlay_cfg.get("mode","full")
    for overlay_number,overlay_index in enumerate(overlay_indices):
        next_layer=f"layer{overlay_number+1}"
        if mode=="stickers":
            size=int(overlay_cfg.get("size",180));positions=overlay_cfg.get("positions",[]);position=positions[overlay_number%len(positions)] if positions else {"x":24,"y":24};sx=position.get("x",24);sy=position.get("y",24);sw=int(position.get("width",size));sh=int(position.get("height",size))
            filters.append(f"[{overlay_index}:v]fps={fps},scale={sw}:{sh}:force_original_aspect_ratio=decrease,format=rgba[fg{overlay_number}]");filters.append(f"[{last}][fg{overlay_number}]overlay=x={sx}:y={sy}:shortest=1:eof_action=repeat[{next_layer}]")
        else:
            filters.append(f"[{overlay_index}:v]scale={width}:{height}:force_original_aspect_ratio=decrease[fg{overlay_number}]");filters.append(f"[{last}][fg{overlay_number}]overlay=(W-w)/2:(H-h)/2:shortest=1:eof_action=repeat[{next_layer}]")
        last=next_layer
    if title_index is not None:
        title_cfg=template.get("title",{});title_x=int(title_cfg.get("x",0));title_y=int(title_cfg.get("y",10));filters.append(f"[{title_index}:v]format=rgba[title]");filters.append(f"[{last}][title]overlay={title_x}:{title_y}:shortest=1:eof_action=repeat[titled]");last="titled"
    effects=[]
    if effect.get("vignette"):effects.append("vignette=PI/5")
    if int(effect.get("noise",0))>0:effects.append(f"noise=alls={int(effect['noise'])}:allf=t")
    fade=float(effect.get("fadeSeconds",0));
    if fade>0:effects += [f"fade=t=in:st=0:d={fade}",f"fade=t=out:st={max(0,duration-fade):.3f}:d={fade}"]
    effects += [f"fps={fps}","format=yuv420p"]
    filters.append(f"[{last}]"+",".join(effects)+"[vout]")
    main_info=probe(main);audio_map=None
    if main_info["has_audio"] and music_index is not None:
        filters.append(f"[0:a]volume={audio.get('originalVolume',1)}[original]");filters.append(f"[{music_index}:a]volume={audio.get('musicVolume',0.14)},atrim=duration={duration}[music]");filters.append(f"[original][music]amix=inputs=2:duration=first:dropout_transition=2,loudnorm=I={audio.get('loudnessTarget',-16)}:TP=-1.5:LRA=11[aout]");audio_map="[aout]"
    elif main_info["has_audio"]:
        filters.append(f"[0:a]volume={audio.get('originalVolume',1)},loudnorm=I={audio.get('loudnessTarget',-16)}:TP=-1.5:LRA=11[aout]");audio_map="[aout]"
    elif music_index is not None:
        filters.append(f"[{music_index}:a]volume={audio.get('musicVolume',0.14)},atrim=duration={duration},afade=t=out:st={max(0,duration-0.5)}:d=0.5[aout]");audio_map="[aout]"
    args += ["-filter_complex",";".join(filters),"-map","[vout]"]
    if audio_map:args += ["-map",audio_map,"-c:a",enc.get("audioCodec","aac"),"-b:a",enc.get("audioBitrate","192k")]
    else:args += ["-an"]
    args += ["-t",f"{duration:.3f}","-c:v",enc.get("codec","libx264"),"-preset",enc.get("preset","medium"),"-crf",str(enc.get("crf",22)),"-movflags","+faststart",str(out)];execute(args)

def mark_used(db:sqlite3.Connection,job_id:str,asset:dict[str,Any]|None,role:str,index:int)->None:
    if not asset:return
    stamp=int(time.time()*1000);db.execute("INSERT OR IGNORE INTO material_usage(job_id,asset_id,role,variant_index,used_at) VALUES(?,?,?,?,?)",(job_id,asset["id"],role,index,stamp));db.execute("UPDATE material_assets SET last_used_at=?,use_count=use_count+1 WHERE id=?",(stamp,asset["id"]));db.commit()

def run_job(config_path:Path)->dict[str,Any]:
    cfg=json.loads(config_path.read_text("utf-8"));template=json.loads(Path(cfg["template_path"]).read_text("utf-8"));source=Path(cfg["source"]);output_dir=Path(cfg["output_dir"]);output_dir.mkdir(parents=True,exist_ok=True)
    job_id=cfg["job_id"];batch=int(cfg["batch_count"]);rng=random.Random(int(cfg["seed"]));db=sqlite3.connect(cfg["database_path"],timeout=30);ensure_ledger(db)
    emit("progress",stage="analyze",progress=.05,message="正在分析主视频");source_info=probe(source);scenes=scene_times(source,source_info["duration"]);strategy=cfg.get("highlight_strategy","scene-density")
    preferred=cfg.get("preferred_segments") or []
    if preferred:
        segments=[]
        for index,item in enumerate(preferred):
            try:
                start=max(0.0,min(source_info["duration"],float(item["start"])));end=max(start,min(source_info["duration"],float(item["end"])))
                if end-start>0.05:segments.append({"id":str(item.get("id") or f"clip-{index+1:03d}"),"start":round(start,3),"end":round(end,3),"score":round(float(item.get("score",item.get("confidence",1))),3)})
            except (TypeError,ValueError):
                continue
    else:
        segments=choose_contiguous_segment(source_info["duration"],float(cfg["target_duration"]),scenes) if strategy=="contiguous" else choose_segments(source_info["duration"],float(cfg["target_duration"]),scenes)
    if not segments:raise RuntimeError("没有可用的高光时间段")
    emit("analysis",source=str(source),probe=source_info,sceneCuts=len(scenes),segments=segments,intent=cfg.get("intent_analysis"))
    job_dir=config_path.parent;segment_mode=cfg.get("segment_mode","combined");plans=[]
    if segment_mode=="each" and preferred:
        for index,segment in enumerate(segments):plans.append({"clip_id":segment.get("id") or f"clip-{index+1:03d}","segment":segment,"main":job_dir/f"highlight-{index+1:03d}.mp4"})
    else:plans=[{"clip_id":None,"segment":None,"main":job_dir/"highlight-main.mp4"}]
    for index,plan in enumerate(plans):
        render_segments=[plan["segment"]] if plan["segment"] else segments
        emit("progress",stage="highlight",progress=.2+.08*(index/max(len(plans),1)),message=f"正在生成 {plan['clip_id'] or '高光时间线'}")
        render_highlights(source,plan["main"],render_segments,source_info,template["encoding"]);plan["duration"]=probe(plan["main"])["duration"]
    strict=bool(cfg.get("strict_no_repeat",True));cooldown=float(cfg.get("cooldown_days",7));policy=template.get("materialPolicy",{});overlay_cfg=template.get("overlay",{});stickers_per_output=int(overlay_cfg.get("count",1)) if overlay_cfg.get("mode")=="stickers" else 1
    assembly_variants=cfg.get("assembly_variants") or []
    if assembly_variants:
        def assembled_asset(value:dict[str,Any]|None)->dict[str,Any]|None:
            if not value:return None
            return{"id":value["id"],"path":Path(value["path"]),"sha256":value.get("sha256"),"last_used_at":None,"use_count":0}
        backgrounds=[assembled_asset(item.get("background")) for item in assembly_variants]
        overlays=[assembled_asset(asset) for item in assembly_variants for asset in item.get("overlays",[])]
        music=[assembled_asset(item.get("music")) for item in assembly_variants]
    else:
        backgrounds=select_assets(db,media_files(cfg.get("background_dir",""),VIDEO_EXT),"background",batch,cooldown,strict,rng)
        overlays=select_assets(db,media_files(cfg.get("overlay_dir",""),VIDEO_EXT|IMAGE_EXT),"overlay",batch*stickers_per_output,cooldown,strict,rng)
        music=select_assets(db,media_files(cfg.get("music_dir",""),AUDIO_EXT),"music",batch,cooldown,bool(policy.get("strictMusic",strict)),rng)
    title_card=create_title_card(str(cfg.get("title",template.get("title",{}).get("defaultText",""))),job_dir/"title.png",int(template.get("title",{}).get("width",template["canvas"]["width"])),template.get("title",{}))
    outputs=[];total_outputs=max(1,len(plans)*batch);output_number=0
    for clip_number,plan in enumerate(plans):
        main=plan["main"];duration=plan["duration"]
        for index in range(batch):
            output_number+=1;emit("progress",stage="render",progress=.3+.6*((output_number-1)/total_outputs),message=f"正在渲染 {plan['clip_id'] or '高光'} · 第 {index+1}/{batch} 个成片")
            selected_overlays=[asset["path"] for asset in overlays[index*stickers_per_output:(index+1)*stickers_per_output] if asset]
            suffix=f"-clip-{clip_number+1:03d}" if plan["clip_id"] else ""
            out=output_dir/f"{source.stem}{suffix}-remix-{job_id[-8:]}-{index+1:02d}.mp4";render_variant(main,out,backgrounds[index]["path"] if backgrounds[index] else None,selected_overlays,music[index]["path"] if music[index] else None,title_card,template,duration)
            result_info=probe(out)
            if result_info["width"]!=int(template["canvas"]["width"]) or result_info["height"]!=int(template["canvas"]["height"]):raise RuntimeError("成片质检失败：画布尺寸不符合模板")
            if abs(result_info["duration"]-duration)>1.0:raise RuntimeError("成片质检失败：时长偏差过大")
            usage_index=clip_number*batch+index
            mark_used(db,job_id,backgrounds[index],"background",usage_index);mark_used(db,job_id,music[index],"music",usage_index)
            for asset in overlays[index*stickers_per_output:(index+1)*stickers_per_output]:mark_used(db,job_id,asset,"overlay",usage_index)
            outputs.append({"path":str(out),"sha256":sha_file(out),"bytes":out.stat().st_size,"probe":result_info,"clipIndex":clip_number+1 if plan["clip_id"] else None,"clipId":plan["clip_id"],"variantIndex":index+1,"materials":{"background":str(backgrounds[index]["path"]) if backgrounds[index] else None,"overlays":[str(path) for path in selected_overlays],"music":str(music[index]["path"]) if music[index] else None},"title":str(cfg.get("title",template.get("title",{}).get("defaultText","")))})
    manifest={"schemaVersion":1,"jobId":job_id,"assemblyId":cfg.get("assembly_id"),"template":{"id":template["id"],"name":template["name"]},"source":{"path":str(source),"sha256":sha_file(source),**source_info},"highlight":{"strategy":cfg.get("highlight_strategy"),"segmentMode":segment_mode,"sceneCuts":scenes,"segments":segments,"intent":cfg.get("intent_analysis")},"seed":cfg["seed"],"cooldownDays":cfg.get("cooldown_days"),"outputs":outputs,"createdAt":int(time.time()*1000)}
    manifest_path=output_dir/f"{job_id}-manifest.json";manifest_path.write_text(json.dumps(manifest,ensure_ascii=False,indent=2),"utf-8");db.close();result={"manifest":str(manifest_path),"outputs":outputs,"segments":segments};emit("progress",stage="quality-check",progress=.95,message="成片质检通过");emit("completed",result=result);return result

def make_demo(root:Path)->dict[str,str]:
    root.mkdir(parents=True,exist_ok=True);inputs=root/"inputs";backgrounds=root/"backgrounds";overlays=root/"overlays";music=root/"music";outputs=root/"outputs"
    for folder in [inputs,backgrounds,overlays,music,outputs]:folder.mkdir(parents=True,exist_ok=True)
    ffmpeg=tool("ffmpeg");source=inputs/"demo-drama.mp4";bg1=backgrounds/"demo-background-01.mp4";bg2=backgrounds/"demo-background-02.mp4";overlay1=overlays/"demo-overlay-01.png";overlay2=overlays/"demo-overlay-02.png";song1=music/"demo-music.m4a";song2=music/"demo-music-02.m4a"
    execute([ffmpeg,"-y","-f","lavfi","-i","testsrc2=size=1280x720:rate=30","-f","lavfi","-i","sine=frequency=660:sample_rate=48000","-t","12","-vf","hue=h=15*t:s=1.2","-c:v","libx264","-preset","ultrafast","-pix_fmt","yuv420p","-c:a","aac",str(source)])
    execute([ffmpeg,"-y","-f","lavfi","-i","cellauto=size=720x1280:rate=30:rule=30","-t","12","-vf","format=yuv420p,hue=h=60*t","-c:v","libx264","-preset","ultrafast",str(bg1)])
    execute([ffmpeg,"-y","-f","lavfi","-i","mandelbrot=size=720x1280:rate=30","-t","12","-vf","format=yuv420p,hue=h=25*t","-c:v","libx264","-preset","ultrafast",str(bg2)])
    execute([ffmpeg,"-y","-f","lavfi","-i","color=c=black@0.0:size=1080x1920:d=1,format=rgba,drawbox=x=38:y=38:w=1004:h=1844:color=white@0.42:t=5,drawbox=x=78:y=1650:w=924:h=132:color=black@0.22:t=fill","-frames:v","1","-update","1",str(overlay1)])
    execute([ffmpeg,"-y","-f","lavfi","-i","color=c=black@0.0:size=1080x1920:d=1,format=rgba,drawbox=x=26:y=26:w=1028:h=1868:color=0xC7F36B@0.38:t=4,drawbox=x=90:y=110:w=260:h=18:color=white@0.48:t=fill,drawbox=x=730:y=1792:w=260:h=18:color=white@0.48:t=fill","-frames:v","1","-update","1",str(overlay2)])
    execute([ffmpeg,"-y","-f","lavfi","-i","sine=frequency=180:sample_rate=48000","-t","12","-c:a","aac","-b:a","128k",str(song1)])
    execute([ffmpeg,"-y","-f","lavfi","-i","sine=frequency=246:sample_rate=48000","-t","12","-af","tremolo=f=3.5:d=0.35","-c:a","aac","-b:a","128k",str(song2)])
    result={"source":str(source),"backgroundDir":str(backgrounds),"overlayDir":str(overlays),"musicDir":str(music),"outputDir":str(outputs)};emit("demo.created",result=result);return result

def main()->int:
    parser=argparse.ArgumentParser();sub=parser.add_subparsers(dest="command",required=True);run=sub.add_parser("run");run.add_argument("--config",required=True);demo=sub.add_parser("demo");demo.add_argument("--root",required=True);args=parser.parse_args()
    try:
        if args.command=="run":run_job(Path(args.config))
        else:make_demo(Path(args.root))
        return 0
    except Exception as exc:emit("failed",error=str(exc));print(str(exc),file=sys.stderr);return 1

if __name__=="__main__":raise SystemExit(main())
