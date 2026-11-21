D=~/StoryTown/render-tests/prime-pod-2026-10-18; mkdir -p $D
python3 run_recipe.py ~/GitHub/story-town/workflows/text-image-to-video/workflow.json "$D/${NAME:-00a_smoke_t2v_ltx2.5-distilled-bf16_8steps_1280x704_5s_24fps_seed42}.mp4" \
 --swap ltx-2.5-22b-distilled-transformer-comfy-int8-convrot.safetensors=ltx-2.5-22b-distilled-transformer-bf16.safetensors \
 --swap gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors=gemma4-12b-with-proj-ltx-2.5-bf16.safetensors \
 --swap ltx-2.5-video-vae-conv-bf16.safetensors=ltx-2.5-video-vae-bf16.safetensors \
 --swap lora_blank.safetensors=ltx-2.5-22b-ic-lora-clean-plate-1.0.safetensors \
 --set 5014:5506.value=false --set 5514:3059.width=${W:-1280} --set 5514:3059.height=${H:-704} --image 2004=$HOME/StoryTown/render-tests/cloud-reference/contact.png "$@" \
 --set '5508.value="A film still come to life: a woman in a red coat stands on a rainy city street at night, a neon sign reading STORY TOWN glows above a cafe, rain falls, cars pass with reflections on the wet asphalt, she slowly turns toward the camera, cinematic"'
