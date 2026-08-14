from fastapi import FastAPI, HTTPException
import pandas as pd
from pydantic import BaseModel, Field
import joblib
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="NYC Airbnb Room-Type Predictor")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# NOTE: filename is case-sensitive on Linux — this must match the actual
# file on disk (yours is "Model_pipeline.pkl", not "Model_Pipeline.pkl").
MODEL_PATH = "Model_pipeline.pkl"
model = joblib.load(MODEL_PATH)


class Features(BaseModel):
    latitude: float = Field(..., ge=-90, le=90, description="Latitude coordinate")
    longitude: float = Field(..., ge=-180, le=180, description="Longitude coordinate")
    price: float = Field(..., gt=0, description="Price per night, must be positive")
    minimum_nights: int = Field(..., ge=1, le=365, description="Minimum nights required for booking")
    number_of_reviews: int = Field(..., ge=0, description="Total number of reviews")
    reviews_per_month: float = Field(..., ge=0, description="Average reviews per month")
    calculated_host_listings_count: int = Field(..., ge=0, description="Number of listings by the host")
    availability_365: int = Field(..., ge=0, le=365, description="Days available out of 365")
    neighbourhood_group: str = Field(..., min_length=1, description="Borough or neighbourhood group")
    neighbourhood: str = Field(..., min_length=1, description="Specific neighbourhood name")


@app.get("/")
def greet():
    return {"message": "NYC Airbnb room-type predictor is running"}


@app.post("/predict")
def predict(features: Features):
    # The pipeline's ColumnTransformer selects columns by name, so we just
    # need a one-row DataFrame with the right column names present —
    # no manual column list required (and the old one had typos anyway).
    row = pd.DataFrame([features.model_dump()])

    try:
        prediction = model.predict(row)[0]
        proba = model.predict_proba(row)[0]
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Prediction failed: {exc}")

    probabilities = {cls: float(p) for cls, p in zip(model.classes_, proba)}

    return {
        "predicted_room_type": prediction,
        "probabilities": probabilities,
    }





