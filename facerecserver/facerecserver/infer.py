import torch
from Models.mtcnn import MTCNN
from Models.inception_resnet_v1 import InceptionResnetV1

# Initialize models (do this once, outside the function)
device = torch.device('cuda:0' if torch.cuda.is_available() else 'cpu')

mtcnn = MTCNN(
    image_size=160, 
    margin=0, 
    min_face_size=20,
    thresholds=[0.6, 0.7, 0.7], 
    factor=0.709, 
    post_process=True,
    device=device
)

resnet = InceptionResnetV1(pretrained='vggface2').eval().to(device)

def get_embedding_with_prob(img):
    
    
    aligned, prob = mtcnn(img, return_prob=True)
    
    if aligned is None:
        print(f"No face detected (or prob too low).")
        return None, None

    aligned = aligned.unsqueeze(0).to(device)
    
    with torch.no_grad():
        embedding = resnet(aligned).squeeze(0).cpu()
    
    print(f'Face detected with probability: {prob:.6f}')
    return embedding, prob