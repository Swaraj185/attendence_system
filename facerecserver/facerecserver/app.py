from fastapi import FastAPI, File, UploadFile, HTTPException
import uvicorn
import io
from PIL import Image
import infer  # Import your inference logic from infer.py
# Import your specific face recognition model/library here
# import face_recognition 

app = FastAPI(title="Face Recognition API")

@app.post("/recognize")
async def recognize_image(file: UploadFile = File(...)):
    # 1. Read the uploaded file
    try:
        image_bytes = await file.read()
        image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid image file")

    # 2. Run Inference (Replace with your actual model logic)
    # Example using a generic placeholder:
    # results = your_model.predict(image)
    embedding, prob = infer.get_embedding_with_prob(image)
    if embedding is None:
        results={"status": "no face detected", "embedding": embedding, "probability": prob}  
    else:
        results = {"status": "detected",  "embedding": embedding.tolist(), "probability": prob}    

    return results

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
